"""Continuidad local de objetivos multifase de Brain.

Guarda por ID la fase, el intento y la evidencia en el directorio Git común y responde
con la siguiente acción en texto. Nunca lanza agentes, comandos ni llamadas de red, y el
contenido del estado se trata como dato. Cada llamada hace una sola transición.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain

STATES = ("activo", "pausado", "bloqueado", "cancelado", "completado")
MAX_FASES = 12
MAX_CORRECCIONES = 3  # por fase y ronda; al superarlo se bloquea y se escala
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


def path_for(key):
    return folder() / (valid_id(key) + ".json")


def check(obj, key):
    if not isinstance(obj, dict):
        raise ValueError("Estado de objetivo incompleto o alterado: " + key)
    fases = obj.get("fases")
    if obj.get("id") != key or obj.get("estado") not in STATES or not isinstance(obj.get("eventos"), list) \
            or not isinstance(fases, list) or not 1 <= len(fases) <= MAX_FASES \
            or type(obj.get("actual")) is not int or not 0 <= obj["actual"] <= len(fases) \
            or type(obj.get("intento")) is not int or obj["intento"] < 1 \
            or type(obj.get("rev")) is not int \
            or not re.fullmatch("[a-f0-9]{40}", str(obj.get("base"))) \
            or not all(isinstance(f, dict) and f.get("estado") in ("pendiente", "en-curso", "aceptada")
                       and isinstance(f.get("nombre"), str) and isinstance(f.get("criterios"), str)
                       and type(f.get("correcciones")) is int for f in fases) \
            or (obj["estado"] == "completado") != all(f["estado"] == "aceptada" for f in fases):
        raise ValueError("Estado de objetivo incompleto o alterado: " + key)
    return obj


def load(key):
    p = path_for(key)
    if not p.is_file():
        raise ValueError("No existe el objetivo " + key)
    try:
        return check(json.loads(p.read_text(encoding="utf-8")), key)
    except json.JSONDecodeError:
        raise ValueError("Estado de objetivo ilegible: " + key) from None


def save(obj, expected_rev):
    """Escritura atómica. Si otra sesión cambió el estado entretanto, no se pisa."""
    p = path_for(obj["id"])
    if p.exists() and json.loads(p.read_text(encoding="utf-8")).get("rev") != expected_rev:
        raise ValueError("El estado cambió en otra sesión. Vuelve a consultar antes de seguir")
    obj["rev"] = expected_rev + 1
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    os.replace(tmp, p)


def log(obj, accion, detalle):
    obj["eventos"].append({"utc": now(), "accion": accion, "fase": obj["actual"] + 1,
                           "intento": obj["intento"], "detalle": detalle})


def next_action(obj):
    key, n, total = obj["id"], obj["actual"], len(obj["fases"])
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
    fase = obj["fases"][n]
    modo = "correccion" if fase["correcciones"] else "desarrollo"
    return ("Fase %d/%d «%s». Encarga ya a Claude Code con --model opus: encargo-claude.py %s %s "
            "--intento %d. Valida tú con evidencia y registra aceptar o corregir. Continúa sin "
            "pedir permiso ni cerrar el turno." % (n + 1, total, fase["nombre"], modo, key, obj["intento"]))


def report(obj, prefix):
    print(prefix, obj["id"], "·", obj["estado"], "· fase", min(obj["actual"] + 1, len(obj["fases"])),
          "de", len(obj["fases"]), "· intento", obj["intento"])
    print("SIGUIENTE:", next_action(obj))


def require_active(obj):
    if obj["estado"] != "activo":
        raise ValueError("El objetivo está %s. Consulta la siguiente acción con estado" % obj["estado"])


def cmd_abrir(opt):
    p = path_for(opt.id)
    if p.exists():
        raise ValueError("El objetivo ya existe. Usa estado o reanudar con el mismo ID")
    if not 1 <= len(opt.fase) <= MAX_FASES:
        raise ValueError("Indica de 1 a %d fases" % MAX_FASES)
    fases = []
    for raw in opt.fase:
        name, sep, crit = raw.partition("::")
        if not sep:
            raise ValueError("Cada fase va como «Nombre :: criterios comprobables»")
        fases.append({"nombre": text(name, "Nombre de fase", 2, 80),
                      "criterios": text(crit, "Criterios"), "estado": "pendiente",
                      "correcciones": 0, "bloqueo": None, "sha": None, "evidencia": None})
    fases[0]["estado"] = "en-curso"
    obj = {"id": opt.id, "objetivo": text(opt.objetivo, "Objetivo"), "base": brain.sha("HEAD"),
           "rama": brain.git("branch", "--show-current") or "(separada)", "estado": "activo",
           "actual": 0, "intento": 1, "fases": fases, "eventos": [], "rev": 0}
    log(obj, "abrir", "%d fases" % len(fases))
    save(obj, 0)
    report(obj, "ABIERTO")


def cmd_aceptar(opt):
    obj = load(opt.id)
    require_active(obj)
    fase = obj["fases"][obj["actual"]]
    target = brain.sha(opt.sha)
    previous = [f["sha"] for f in obj["fases"] if f["sha"]]
    floor = previous[-1] if previous else obj["base"]
    if not brain.ancestor(floor, target):
        raise ValueError("El SHA no desciende de la base ni de la fase aceptada anterior")
    dirty = len(brain.git("status", "--porcelain").splitlines())
    fase.update(estado="aceptada", sha=target, evidencia=text(opt.evidencia, "Evidencia"),
                bloqueo=None, sin_confirmar=dirty)
    log(obj, "aceptar", target[:10] + (" · %d archivos sin confirmar" % dirty if dirty else ""))
    obj["actual"] += 1
    if obj["actual"] == len(obj["fases"]):
        obj["estado"] = "completado"
        obj["actual"] = len(obj["fases"]) - 1
    else:
        obj["fases"][obj["actual"]]["estado"] = "en-curso"
        obj["intento"] += 1
    save(obj, obj["rev"])
    report(obj, "ACEPTADA")


def cmd_corregir(opt):
    obj = load(opt.id)
    require_active(obj)
    fase = obj["fases"][obj["actual"]]
    motivo = text(opt.motivo, "Motivo")
    clave = opt.bloqueo and text(opt.bloqueo, "Clave de bloqueo", 2, 60).lower()
    fase["correcciones"] += 1
    obj["intento"] += 1
    log(obj, "corregir", motivo)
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
            obj = check(json.loads(p.read_text(encoding="utf-8")), p.stem)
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
            print(" ", e["utc"], e["accion"], "fase", e["fase"], "intento", e["intento"], "·", e["detalle"])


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
    p = subs.add_parser("aceptar", help="Validación independiente de Codex de la fase actual")
    p.add_argument("id")
    p.add_argument("--sha", required=True)
    p.add_argument("--evidencia", required=True)
    p = subs.add_parser("corregir", help="Devuelve la fase actual con el mismo ID")
    p.add_argument("id")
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
    {"abrir": cmd_abrir, "estado": cmd_estado, "aceptar": cmd_aceptar,
     "corregir": cmd_corregir}.get(opt.cmd, cmd_simple)(opt)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, KeyError, TypeError) as err:
        print("No se registra:", err, file=sys.stderr)
        sys.exit(2)
