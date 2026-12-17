"""Continuidad local de objetivos multifase de Brain.

Guarda por ID la fase, el intento y la evidencia en el directorio Git común y responde
con la siguiente acción en texto. Cada avance se vincula al pedido y a la respuesta reales
de encargo-claude.py del mismo ID e intento. Nunca lanza agentes, comandos ni llamadas
de red, y el contenido guardado se trata como dato: no se copia en ninguna orden.
Cada llamada hace una sola transición, bajo bloqueo mutuo y con escritura atómica.
"""
import argparse
import contextlib
import datetime as dt
import json
import os
from pathlib import Path
import re
import sys
import time
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain
import brain_canal as canal

STATES = ("activo", "pausado", "bloqueado", "cancelado", "completado")
ACCIONES = ("abrir", "aceptar", "corregir", "bloquear", "pausar", "cancelar", "reanudar", "lanzar", "fallo")
MAX_FASES = 12
MAX_CORRECCIONES = 3  # por fase y ronda; al superarlo se bloquea y se escala
MAX_FALLOS = 2  # lanzamientos sin entrega en el mismo intento; al llegar se bloquea
LOCK_WAIT = 5.0  # segundos esperando a otra sesión antes de fallar sin escribir
HEX40 = re.compile("[a-f0-9]{40}")
RAMA = re.compile(r"[A-Za-z0-9._/-]{1,120}|\(separada\)")
ENC = "python -I -X utf8 scripts/encargo-claude.py"
OBJ = "python -I -X utf8 scripts/brain_objetivo.py"
SECRET = re.compile(r"(sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abp]-|AKIA[0-9A-Z]{16}"
                    r"|-----BEGIN|(?i:password|passwd|contraseña|token|api[_-]?key|secret)\s*[:=])")


def now():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def text(value, label, low=10, high=600):
    value = (value or "").strip()
    if not low <= len(value) <= high:
        raise ValueError("%s: usa entre %d y %d caracteres" % (label, low, high))
    if re.search(r"[\x00-\x08\x0b-\x1f\x7f]", value):
        raise ValueError(label + ": contiene caracteres de control")
    if SECRET.search(value):
        raise ValueError(label + ": parece contener un secreto. Usa una referencia sin credenciales")
    return value


def valid_id(key):
    if not re.fullmatch(r"[A-Z][A-Z0-9-]{1,39}", key or ""):
        raise ValueError("Identificador inválido")
    return key


def folder():
    return brain.registry() / "objetivos"


def inbox():
    """Misma bandeja que encargo-claude.py: <git común>/brain-fase0/encargos."""
    return brain.registry() / "encargos"


def path_for(key):
    return folder() / (valid_id(key) + ".json")


def read_json(path, label):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise ValueError(label + " ilegible") from None


def bad(key, why):
    return ValueError("Estado de objetivo incompleto o alterado (%s): %s" % (why, key))


def check(obj, key):
    """Valida forma y coherencia entre fases, eventos e intento. Falla cerrado."""
    if not isinstance(obj, dict):
        raise bad(key, "formato")
    fases = obj.get("fases")
    if obj.get("id") != key or obj.get("estado") not in STATES or not isinstance(obj.get("eventos"), list) \
            or not isinstance(obj.get("objetivo"), str) or not isinstance(obj.get("rama"), str) \
            or not RAMA.fullmatch(obj["rama"]) \
            or not isinstance(fases, list) or not 1 <= len(fases) <= MAX_FASES \
            or type(obj.get("actual")) is not int or not 0 <= obj["actual"] < len(fases) \
            or type(obj.get("intento")) is not int or obj["intento"] < 1 \
            or type(obj.get("rev")) is not int or not HEX40.fullmatch(str(obj.get("base"))):
        raise bad(key, "campos")
    for f in fases:
        if not isinstance(f, dict):
            raise bad(key, "fase")
        f.setdefault("lanzado", None)  # estados de 42b2f50e no tenían estos campos
        f.setdefault("fallos", 0)
        if f.get("estado") not in ("pendiente", "en-curso", "aceptada") \
                or not isinstance(f.get("nombre"), str) or not isinstance(f.get("criterios"), str) \
                or type(f.get("correcciones")) is not int or f["correcciones"] < 0 \
                or type(f["fallos"]) is not int or not 0 <= f["fallos"] <= MAX_FALLOS \
                or not (f["lanzado"] is None or (type(f["lanzado"]) is int and f["lanzado"] >= 1)):
            raise bad(key, "fase")
        if f["estado"] == "aceptada":
            if not HEX40.fullmatch(str(f.get("sha"))) or not isinstance(f.get("evidencia"), str):
                raise bad(key, "evidencia de fase")
        elif f.get("sha") is not None:
            raise bad(key, "SHA en fase sin aceptar")
    n, completo = obj["actual"], obj["estado"] == "completado"
    if completo and n != len(fases) - 1:
        raise bad(key, "cierre")
    orden = ["aceptada"] * n + ["aceptada" if completo else "en-curso"] + ["pendiente"] * (len(fases) - n - 1)
    if [f["estado"] for f in fases] != orden:
        raise bad(key, "orden de fases")
    ev = obj["eventos"]
    if not all(isinstance(e, dict) and e.get("accion") in ACCIONES for e in ev):
        raise bad(key, "eventos")
    count = lambda accion: sum(e["accion"] == accion for e in ev)  # noqa: E731
    if count("aceptar") != n + completo \
            or obj["intento"] != 1 + count("corregir") + count("aceptar") - completo:
        raise bad(key, "intentos")
    return obj


def load(key):
    p = path_for(key)
    if not p.is_file():
        raise ValueError("No existe el objetivo " + key)
    return check(read_json(p, "Estado de objetivo " + key), key)


@contextlib.contextmanager
def locked(key):
    """Bloqueo mutuo entre procesos y worktrees: archivo creado en exclusiva."""
    lock = folder() / (valid_id(key) + ".lock")
    lock.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + LOCK_WAIT
    while True:
        try:
            fd = os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except (FileExistsError, PermissionError):  # Windows: borrado pendiente da PermissionError
            if time.monotonic() >= deadline:
                raise ValueError("Otra sesión está escribiendo %s. No se pisa. Si no queda ninguna activa, "
                                 "revisa y borra %s" % (key, lock.name)) from None
            time.sleep(0.05)
    try:
        os.write(fd, ("%d %s\n" % (os.getpid(), now())).encode("ascii"))
    finally:
        os.close(fd)
    try:
        yield
    finally:
        os.unlink(lock)


def replace(src, dst):
    for i in range(40):  # Windows rechaza el reemplazo si un lector tiene el archivo abierto
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if i == 39:
                raise
            time.sleep(0.05)


def save(obj, expected_rev):
    """Bajo bloqueo: relee la revisión, valida y reemplaza de forma atómica.
    expected_rev=None crea el objetivo y falla si ya existe."""
    key = obj["id"]
    p = path_for(key)
    with locked(key):
        if expected_rev is None:
            if p.exists():
                raise ValueError("El objetivo ya existe. Usa estado o reanudar con el mismo ID")
            rev = 0
        else:
            current = read_json(p, "Estado de objetivo " + key) if p.is_file() else None
            if not isinstance(current, dict) or current.get("rev") != expected_rev:
                raise ValueError("El estado cambió en otra sesión. Vuelve a consultar antes de seguir")
            rev = expected_rev
        obj["rev"] = rev + 1
        check(obj, key)
        tmp = p.with_name("%s.%d.%s.tmp" % (p.stem, os.getpid(), uuid.uuid4().hex[:12]))
        try:
            with tmp.open("x", encoding="utf-8") as out:
                out.write(json.dumps(obj, ensure_ascii=False, indent=1) + "\n")
                out.flush()
                os.fsync(out.fileno())
            replace(tmp, p)
        finally:
            if tmp.exists():
                tmp.unlink()


def log(obj, accion, detalle):
    obj["eventos"].append({"utc": now(), "accion": accion, "fase": obj["actual"] + 1,
                           "intento": obj["intento"], "detalle": detalle})


def mode(obj):
    return "correccion" if obj["fases"][obj["actual"]]["correcciones"] else "desarrollo"


def floor(obj):
    previous = [f["sha"] for f in obj["fases"] if f["estado"] == "aceptada"]
    return previous[-1] if previous else obj["base"]


def delivery(obj):
    """Pedido y respuesta del intento vigente, validados como datos. (prefijo, pedido|None, respuesta|None)."""
    key, n = obj["id"], obj["intento"]
    prefix = "%s-%03d" % (key, n)
    found = []
    for kind in ("pedido", "respuesta"):
        p = inbox() / ("%s.%s.json" % (prefix, kind))
        found.append(read_json(p, "Encargo " + p.name) if p.is_file() else None)
    pedido, respuesta = found
    if pedido is not None and (
            not isinstance(pedido, dict) or pedido.get("id") != key or pedido.get("intento") != n
            or pedido.get("tipo") != mode(obj) or pedido.get("rama") != obj["rama"]
            or not HEX40.fullmatch(str(pedido.get("base")))
            or not brain.ancestor(floor(obj), pedido["base"])):
        raise ValueError("El pedido %s no corresponde a este objetivo (ID, intento, tipo %s, rama o base)"
                         % (prefix, mode(obj)))
    if respuesta is not None and (
            pedido is None or not isinstance(respuesta, dict) or respuesta.get("id") != key
            or respuesta.get("intento") != n or respuesta.get("base") != pedido["base"]
            or not HEX40.fullmatch(str(respuesta.get("objetivo")))):
        raise ValueError("La respuesta %s no corresponde a su pedido" % prefix)
    return prefix, pedido, respuesta


def next_action(obj):
    """Solo IDs, números y SHA validados entran en las órdenes; el texto guardado nunca."""
    key, n, total, i = obj["id"], obj["actual"], len(obj["fases"]), obj["intento"]
    estado = obj["estado"]
    if estado == "completado":
        return "Objetivo completo. Entrega a Enric solo el informe final breve con la evidencia por fase."
    if estado == "cancelado":
        return "Cancelado. No encargues, ejecutes ni reanudes nada sin un objetivo nuevo de Enric."
    if estado == "pausado":
        return ("En pausa. No encargues ni ejecutes nada. Solo con instrucción expresa de Enric: "
                "reanudar %s --evidencia." % key)
    if estado == "bloqueado":
        return ("Bloqueo real. Informa a Enric una vez con impacto, alternativas y recomendación. "
                "Tras su decisión: reanudar %s --evidencia." % key)
    sigue = " Continúa sin pedir permiso ni cerrar el turno."
    head = "Fase %d/%d · intento %d. " % (n + 1, total, i)
    try:
        prefix, pedido, respuesta = delivery(obj)
    except ValueError as err:
        return (head + "No lances ni avances: %s. Bloquea y escala: %s bloquear %s --motivo \"…\""
                % (err, OBJ, key))
    modo = mode(obj)
    if pedido is None:
        return (head + "1) Prepara el pedido del intento (redacta tú el texto; no copies texto guardado): "
                "%s %s %s --intento %d --sha %s --texto \"<objetivo de la fase y criterios comprobables%s; "
                "sin datos privados>\" --guardar. Antes comprueba que estás en la rama %s y que ese SHA sigue "
                "siendo HEAD. Después consulta estado %s." % (
                    ENC, modo, key, i, brain.sha("HEAD"),
                    ", motivo de la corrección" if modo == "correccion" else "", obj["rama"], key) + sigue)
    if respuesta is None and obj["fases"][n]["lanzado"] != i:
        accion = (f"agrupa el trabajo para Opus mediante brain_apoyo.py {key} --fase {n+1}"
                  if canal.assigned(canal.mode(), n+1) == "claude" else "implementa con Codex en esta sesión")
        return (head + "2) Pedido %s preparado sobre %s. Comprueba antes que no hay actividad: ninguna sesión "
                "de otro ejecutor abierta en la rama %s, sin commits nuevos sobre esa base y árbol limpio. Si la hay, "
                "espera y no relances. Si no, reserva el lanzamiento con %s lanzar %s --intento %d y, solo si "
                f"queda registrado, {accion}. Usa como dato el "
                "pedido de %s leer %s --intento %d." % (
                    prefix, pedido["base"][:10], obj["rama"], OBJ, key, i, ENC, key, i) + sigue)
    if respuesta is None:
        return (head + "3) %s ya lanzado. No relances ni repitas el trabajo. Si Codex completó el trabajo con "
                "commit en la rama, regístrala con su resumen real: %s respuesta %s --intento %d --sha "
                "<SHA completo entregado> --texto \"<resumen de la entrega>\". Si terminó sin entrega, no "
                "inventes respuesta: %s fallo %s --intento %d --motivo \"…\" (no consume el intento)." % (
                    prefix, ENC, key, i, OBJ, key, i) + sigue)
    return (head + "4) Entrega %s registrada en %s. Revísala de forma independiente (%s leer %s --intento %d) "
            "y registra una sola decisión: %s aceptar %s --intento %d --sha %s --evidencia \"…\" o "
            "%s corregir %s --intento %d --motivo \"…\" [--bloqueo clave]." % (
                prefix, respuesta["objetivo"][:10], ENC, key, i, OBJ, key, i, respuesta["objetivo"],
                OBJ, key, i) + sigue)


def report(obj, prefix):
    print(prefix, obj["id"], "·", obj["estado"], "· fase", obj["actual"] + 1,
          "de", len(obj["fases"]), "· intento", obj["intento"])
    print("SIGUIENTE:", next_action(obj))


def require_active(obj):
    if obj["estado"] != "activo":
        raise ValueError("El objetivo está %s. Consulta la siguiente acción con estado" % obj["estado"])


def require_turn(obj, intento):
    require_active(obj)
    if intento != obj["intento"]:
        raise ValueError("El intento %d no es el vigente (%d). No se repite una transición ya registrada"
                         % (intento, obj["intento"]))
    return delivery(obj)


def require_reply(obj, intento):
    prefix, pedido, respuesta = require_turn(obj, intento)
    if respuesta is None:
        raise ValueError("Sin entrega registrada para %s. Sin pedido y respuesta reales de encargo-claude.py "
                         "no se avanza" % prefix)
    return pedido, respuesta


def cmd_abrir(opt):
    valid_id(opt.id)
    if path_for(opt.id).exists():
        raise ValueError("El objetivo ya existe. Usa estado o reanudar con el mismo ID")
    used = re.compile(re.escape(opt.id) + r"-\d{3}\.(pedido|respuesta)\.json")
    if inbox().is_dir() and any(used.fullmatch(p.name) for p in inbox().iterdir()):
        raise ValueError("La bandeja ya tiene encargos con este ID. Usa un ID nuevo")
    if not 1 <= len(opt.fase) <= MAX_FASES:
        raise ValueError("Indica de 1 a %d fases" % MAX_FASES)
    # Mismo criterio que encargo-claude.py para desarrollo y corrección: si no, la bandeja
    # rechazaría el pedido después y el objetivo quedaría atrapado.
    rama = brain.git("branch", "--show-current")
    if not rama or rama in ("main", "master") or brain.ROOT.name == "kiju-deploy":
        raise ValueError("Prepara antes una rama de trabajo limpia y aislada (no main, master, "
                         "HEAD separado ni kiju-deploy)")
    fases = []
    for raw in opt.fase:
        name, sep, crit = raw.partition("::")
        if not sep:
            raise ValueError("Cada fase va como «Nombre :: criterios comprobables»")
        fases.append({"nombre": text(name, "Nombre de fase", 2, 80),
                      "criterios": text(crit, "Criterios"), "estado": "pendiente",
                      "correcciones": 0, "fallos": 0, "lanzado": None, "bloqueo": None,
                      "sha": None, "evidencia": None})
    fases[0]["estado"] = "en-curso"
    obj = {"id": opt.id, "objetivo": text(opt.objetivo, "Objetivo"), "base": brain.sha("HEAD"),
           "rama": rama, "estado": "activo",
           "actual": 0, "intento": 1, "fases": fases, "eventos": [], "rev": 0}
    log(obj, "abrir", "%d fases" % len(fases))
    save(obj, None)
    report(obj, "ABIERTO")


def cmd_lanzar(opt):
    obj = load(opt.id)
    prefix, pedido, respuesta = require_turn(obj, opt.intento)
    fase = obj["fases"][obj["actual"]]
    if pedido is None:
        raise ValueError("Prepara antes el pedido %s con encargo-claude.py --guardar" % prefix)
    if respuesta is not None:
        raise ValueError("%s ya tiene entrega. Revísala; no se relanza" % prefix)
    if fase["lanzado"] == obj["intento"]:
        raise ValueError("%s ya se lanzó. No se repite: registra la respuesta real o el fallo" % prefix)
    fase["lanzado"] = obj["intento"]
    profile = canal.mode()
    owner = canal.assigned(profile, obj["actual"] + 1)
    log(obj, "lanzar", f"{prefix} · {profile} · {owner}")
    save(obj, obj["rev"])
    report(obj, "LANZAMIENTO RESERVADO")


def cmd_fallo(opt):
    obj = load(opt.id)
    prefix, _pedido, respuesta = require_turn(obj, opt.intento)
    fase = obj["fases"][obj["actual"]]
    if respuesta is not None:
        raise ValueError("%s tiene entrega registrada. Revísala con aceptar o corregir" % prefix)
    if fase["lanzado"] != obj["intento"]:
        raise ValueError("%s no consta lanzado. No hay fallo que registrar" % prefix)
    fase["lanzado"] = None  # el intento no se consume: el mismo pedido puede relanzarse
    fase["fallos"] += 1
    log(obj, "fallo", text(opt.motivo, "Motivo"))
    if fase["fallos"] >= MAX_FALLOS:
        obj["estado"] = "bloqueado"
        log(obj, "bloquear", "%d lanzamientos sin entrega en %s" % (fase["fallos"], prefix))
    save(obj, obj["rev"])
    report(obj, "FALLO SIN ENTREGA")


def cmd_aceptar(opt):
    obj = load(opt.id)
    pedido, respuesta = require_reply(obj, opt.intento)
    fase = obj["fases"][obj["actual"]]
    target = brain.sha(opt.sha)
    if target != respuesta["objetivo"]:
        raise ValueError("El SHA no es el entregado en la respuesta de este intento (%s)"
                         % respuesta["objetivo"][:10])
    if not brain.ancestor(pedido["base"], target):
        raise ValueError("La entrega no desciende de la base del pedido")
    if brain.git("branch", "--show-current") != obj["rama"] or not brain.ancestor(target, brain.sha("HEAD")):
        raise ValueError("Valida en la rama del objetivo con la entrega incluida en HEAD")
    evidencia = text(opt.evidencia, "Evidencia")
    dirty = len(brain.git("status", "--porcelain").splitlines())
    fase.update(estado="aceptada", sha=target, evidencia=evidencia, bloqueo=None, fallos=0,
                sin_confirmar=dirty)
    log(obj, "aceptar", target[:10] + (" · %d archivos sin confirmar" % dirty if dirty else ""))
    if obj["actual"] + 1 == len(obj["fases"]):
        obj["estado"] = "completado"
    else:
        obj["actual"] += 1
        obj["fases"][obj["actual"]]["estado"] = "en-curso"
        obj["intento"] += 1
    save(obj, obj["rev"])
    report(obj, "ACEPTADA")


def cmd_corregir(opt):
    obj = load(opt.id)
    require_reply(obj, opt.intento)
    fase = obj["fases"][obj["actual"]]
    motivo = text(opt.motivo, "Motivo")
    clave = opt.bloqueo and text(opt.bloqueo, "Clave de bloqueo", 2, 60).lower()
    fase["correcciones"] += 1
    fase["fallos"] = 0
    log(obj, "corregir", motivo)
    obj["intento"] += 1
    if clave and clave == fase["bloqueo"]:
        obj["estado"] = "bloqueado"
        log(obj, "bloquear", "Mismo bloqueo repetido sin avance: " + clave)
    elif fase["correcciones"] > MAX_CORRECCIONES:
        obj["estado"] = "bloqueado"
        log(obj, "bloquear", "Límite de %d correcciones en la fase" % MAX_CORRECCIONES)
    fase["bloqueo"] = clave or None
    save(obj, obj["rev"])
    report(obj, "CORRECCIÓN")


def cmd_simple(opt):
    obj = load(opt.id)
    if opt.cmd == "bloquear":
        require_active(obj)
        obj["estado"] = "bloqueado"
        log(obj, "bloquear", text(opt.motivo, "Motivo"))
    elif opt.cmd == "pausar":
        require_active(obj)
        obj["estado"] = "pausado"
        log(obj, "pausar", text(opt.motivo, "Motivo"))
    elif opt.cmd == "cancelar":
        if obj["estado"] in ("cancelado", "completado"):
            raise ValueError("El objetivo ya está cerrado")
        obj["estado"] = "cancelado"
        log(obj, "cancelar", text(opt.motivo, "Motivo"))
    else:  # reanudar: solo de forma explícita y desde evidencia
        if obj["estado"] not in ("pausado", "bloqueado"):
            raise ValueError("Solo se reanuda un objetivo pausado o bloqueado")
        fase = obj["fases"][obj["actual"]]
        fase["bloqueo"] = None
        fase["fallos"] = 0
        fase["lanzado"] = None  # SIGUIENTE vuelve a exigir comprobar actividad antes de lanzar
        if fase["correcciones"] > MAX_CORRECCIONES:
            fase["correcciones"] = 1  # nueva ronda acotada tras la decisión
        obj["estado"] = "activo"
        log(obj, "reanudar", text(opt.evidencia, "Evidencia"))
    save(obj, obj["rev"])
    report(obj, opt.cmd.upper())


def cmd_estado(opt):
    if not opt.id:
        items = sorted(folder().glob("*.json")) if folder().is_dir() else []
        if not items:
            print("Sin objetivos locales.")
        for p in items:
            obj = load(p.stem)
            print(obj["id"], obj["estado"], "fase %d/%d" % (obj["actual"] + 1, len(obj["fases"])))
        return
    obj = load(opt.id)
    report(obj, "ESTADO")
    for i, f in enumerate(obj["fases"], 1):
        print(" %d. [%s] %s · %s" % (i, f["estado"], f["nombre"], f["criterios"]))
        if f["sha"]:
            print("    %s · %s" % (f["sha"][:10], f["evidencia"]))
    if opt.historial:
        for e in obj["eventos"]:
            print(" ", e.get("utc"), e["accion"], "fase", e.get("fase"), "intento", e.get("intento"),
                  "·", e.get("detalle"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="cmd", required=True)
    p = subs.add_parser("abrir", help="Registra un objetivo con sus fases y criterios")
    p.add_argument("id")
    p.add_argument("--objetivo", required=True)
    p.add_argument("--fase", action="append", default=[], help="«Nombre :: criterios», repetible")
    p = subs.add_parser("estado", help="Solo lectura. Sin ID lista los objetivos")
    p.add_argument("id", nargs="?")
    p.add_argument("--historial", action="store_true")
    p = subs.add_parser("lanzar", help="Reserva el trabajo local de Codex del intento vigente")
    p.add_argument("id")
    p.add_argument("--intento", type=int, required=True)
    p = subs.add_parser("fallo", help="Lanzamiento terminado sin entrega. No consume el intento")
    p.add_argument("id")
    p.add_argument("--intento", type=int, required=True)
    p.add_argument("--motivo", required=True)
    p = subs.add_parser("aceptar", help="Validación independiente de Codex sobre la entrega registrada")
    p.add_argument("id")
    p.add_argument("--intento", type=int, required=True)
    p.add_argument("--sha", required=True)
    p.add_argument("--evidencia", required=True)
    p = subs.add_parser("corregir", help="Devuelve la entrega registrada con el mismo ID")
    p.add_argument("id")
    p.add_argument("--intento", type=int, required=True)
    p.add_argument("--motivo", required=True)
    p.add_argument("--bloqueo", help="Clave corta del bloqueo para detectar repeticiones")
    for name in ("bloquear", "pausar", "cancelar"):
        p = subs.add_parser(name)
        p.add_argument("id")
        p.add_argument("--motivo", required=True)
    p = subs.add_parser("reanudar", help="Reanudación explícita desde evidencia")
    p.add_argument("id")
    p.add_argument("--evidencia", required=True)
    opt = parser.parse_args(argv)
    {"abrir": cmd_abrir, "estado": cmd_estado, "aceptar": cmd_aceptar, "corregir": cmd_corregir,
     "lanzar": cmd_lanzar, "fallo": cmd_fallo}.get(opt.cmd, cmd_simple)(opt)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, KeyError, TypeError) as err:
        print("No se registra:", err, file=sys.stderr)
        sys.exit(2)
