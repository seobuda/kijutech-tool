"""Coordinación local de Brain. Git + Python 3.10+, sin dependencias de la aplicación."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import uuid

ROOT = Path(__file__).resolve().parents[1]
# Referencia de lectura, nunca una validación de calidad o confirmación de producción.
START = "b75f412f2a4a90a1991abfee82a93669900076fa"
LEVELS = ("bajo", "medio", "alto")
EVENTS = ("revisado", "corregir", "validado", "auditado-ux", "autorizado", "desplegado", "en-uso")
# Qué agente respalda cada aceptación (CLAUDE.md, «Quién construye y quién revisa»). Su modelo se lee del commit objetivo.
REVIEWERS = {"validado": "revisor-codigo", "auditado-ux": "auditor-ux"}
VERDICTS = ("aprobar", "aprobar-con-cambios", "bloquear")
# Interfaz de cualquier área: pantallas, piezas comunes y los textos, etiquetas y formatos que se ven aunque vivan en lib/.
# Los mensajes de Telegram y los correos quedan fuera: no son pantallas.
UI = re.compile(r"(app/(?!api/).+|components/.+|public/.+|components\.json|modules/.+/manifest\.json|.+\.(css|tsx)"
                r"|(postcss|tailwind)\.config\..+"
                r"|lib/(.+/)?([^/]+-)?(views?|labels?|glossary|format|text|guide|guidance|nav|metric-rules)(-[^/]+)?\.ts)")
# Papeles de cierre que se commitean después de revisar y no cambian el producto.
CLOSING = re.compile(r"docs/sessions/.+\.md|docs/ESTADO\.md")
GOVERNANCE = {"AGENTS.md", "CLAUDE.md", "docs/DIRECCION.md", "docs/DESPLIEGUE.md",
              "docs/SEGUIMIENTO.md", "package.json", "pnpm-lock.yaml", "middleware.ts",
              "proxy.ts", "instrumentation.ts", ".gitignore", ".gitattributes"}
SENSITIVE = ("scripts/", ".github/", ".claude/", ".codex/", "Dockerfile", "docker-compose",
             "lib/db/", "lib/auth/", "app/(login)/", "lib/ads/", "lib/web/", "app/api/",
             "lib/operaciones/outbox", "lib/operaciones/telegram", "lib/operaciones/email",
             "lib/operaciones/cabina-actions", "lib/agentes/engine", "next.config")


def git(*args):
    p = sp.run(["git", "--no-optional-locks", "-C", str(ROOT), *args],
               capture_output=True, encoding="utf-8", errors="replace")
    if p.returncode:
        raise ValueError(p.stderr.strip() or "Consulta Git fallida")
    return p.stdout.rstrip("\n")


def sha(ref):
    if not re.fullmatch(r"[a-f0-9]{7,40}|HEAD|main", ref):
        raise ValueError("Se necesita un commit de Git, main o HEAD")
    if ref in ("HEAD", "main"):
        name = "refs/heads/main" if ref == "main" else "HEAD"
        return git("rev-parse", "--verify", name + "^{commit}")
    # Un marcador histórico abreviado identifica objetos, nunca una etiqueta o una rama.
    matches = git("rev-parse", "--disambiguate=" + ref).splitlines()
    if len(matches) != 1 or git("cat-file", "-t", matches[0]) != "commit":
        raise ValueError("El SHA no identifica un único commit")
    return matches[0]


def ancestor(a, b):
    return sp.run(["git", "-C", str(ROOT), "merge-base", "--is-ancestor", a, b],
                  capture_output=True, check=False).returncode == 0


def paths(a, b):
    return [p for p in git("diff", "--no-renames", "--name-only", "-z", a, b, "--").split("\0") if p]


def risk(files, declared="bajo", migrate=False):
    # Suelo conservador. El responsable eleva el riesgo por el efecto real.
    if migrate or any(f in GOVERNANCE or f.startswith(SENSITIVE) for f in files):
        return "alto"
    if declared == "alto" or not files:
        return "alto"
    if all(f.startswith("docs/") and f.endswith(".md") for f in files):
        return declared
    return "medio"


def registry():
    return Path(git("rev-parse", "--path-format=absolute", "--git-common-dir")) / "brain-fase0"


def history():
    data = []
    for path in sorted(registry().glob("*.json")):
        row = json.loads(path.read_text(encoding="utf-8"))
        if (not isinstance(row, dict) or row.get("evento") not in EVENTS
                or row.get("riesgo") not in LEVELS or type(row.get("migracion")) is not bool
                or not all(re.fullmatch("[a-f0-9]{40}", row.get(k, "")) for k in ("base", "objetivo"))
                or not isinstance(row.get("evidencia"), str) or not row["evidencia"].strip()
                or not isinstance(row.get("utc"), str) or not row["utc"]):
            raise ValueError("Registro incompleto en " + path.name)
        data.append(row)
    return data


def write_event(row):
    directory = registry()
    directory.mkdir(parents=True, exist_ok=True)
    name = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    path = directory / (name + "-" + uuid.uuid4().hex + ".json")
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({**row, "utc": name}, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def accepted(rows, kind):
    """Una devolución posterior anula la evidencia de aceptación del mismo rango."""
    for row in reversed(rows):
        if row["evento"] in ("corregir", "revisado"):
            return False
        if row["evento"] == kind:
            # Las filas anteriores al 22 dic 2026 no dicen qué modelo revisó: se leen, pero no acreditan.
            return kind not in REVIEWERS or bool(row.get("modelo"))
    return False


def screen_modules(ref):
    """Archivos de lib/ que alguna pantalla importa (pestañas, títulos, catálogos…), también a través de un índice que los
    reexporta. Los `import type` de una línea no pintan."""
    def uses(pattern, spec):
        p = sp.run(["git", "--no-optional-locks", "-C", str(ROOT), "grep", "-zE", pattern, ref, "--", spec],
                   capture_output=True, encoding="utf-8", errors="replace")
        if p.returncode > 1:
            raise ValueError(p.stderr.strip() or "Consulta Git fallida")
        for row in p.stdout.splitlines():
            name, line = row.split("\0", 1)
            if not re.match(r"\s*(import|export) type ", line):
                for mod in re.findall(r"['\"]@/(lib/[^'\"]+)['\"]", line):
                    yield name.split(":", 1)[1], {mod, mod + ".ts", mod + "/index.ts"}

    found = set()
    for _, mods in uses("['\"]@/lib/[^'\"]+['\"]", "*.tsx"):
        found |= mods
    exports = list(uses("^export .* from ['\"]@/lib/", "lib/*.ts"))
    size = -1
    while size != len(found):
        size = len(found)
        for name, mods in exports:
            if name in found:
                found |= mods
    return found


def touches_ui(files, *refs):
    """Se miran la base y el objetivo: quitar una pantalla también es cambiar el diseño."""
    if any(UI.fullmatch(f) for f in files):
        return True
    lib = {f for f in files if f.startswith("lib/") and not f.startswith("lib/db/")}
    return bool(lib) and any(lib & screen_modules(ref) for ref in refs)


def reviewer_model(kind, target):
    """Modelo del agente en el commit que se revisa. Sin modelo fijado, o con el del constructor, no hay revisión válida."""
    name = REVIEWERS[kind]
    text = git("show", target + ":.claude/agents/" + name + ".md")
    head = re.match(r"---\r?\n(.*?)\r?\n---", text, re.S)
    model = re.search(r"^model:[ \t]*(\S+)[ \t]*\r?$", head.group(1), re.M) if head else None
    if not model or model.group(1) == "inherit" or "opus" in model.group(1).lower():
        raise ValueError("El agente " + name + " debe fijar un modelo distinto del constructor (Opus)")
    return model.group(1)


def same_product(old, new):
    """La fusión y los papeles de cierre cambian el SHA, no el producto: la revisión de la rama sigue valiendo."""
    return old == new or (ancestor(old, new) and all(CLOSING.fullmatch(f) for f in paths(old, new)))


def assess(a, b, declared, migrate, data):
    if not ancestor(a, b):
        raise ValueError("Base ajena o historial divergente. Reconciliar antes de validar")
    # La autorización de Enric es siempre para el SHA exacto: nunca se hereda.
    # Una devolución vale para los dos modos, con o sin migración: el defecto es del producto.
    rows = [r for r in data if r["base"] == a
            and (r["migracion"] == migrate or r["evento"] in ("corregir", "revisado"))
            and (r["objetivo"] == b or (r["evento"] != "autorizado" and same_product(r["objetivo"], b)))]
    delta = paths(a, b)
    level = max([risk(delta, declared, migrate)] + [r["riesgo"] for r in rows], key=LEVELS.index)
    missing = []
    if not delta:
        missing.append("sin diferencias publicables")
    validation = accepted(rows, "validado")
    # Una observación posterior del servidor no anula una devolución pendiente.
    pending = any(r["evento"] in ("corregir", "revisado") for r in rows)
    if not validation and (level != "bajo" or pending):
        missing.append("revisión de código (agente revisor-codigo → validado)")
    if touches_ui(delta, a, b) and not accepted(rows, "auditado-ux"):
        missing.append("auditoría de diseño (agente auditor-ux → auditado-ux)")
    reviewed = not missing
    if level == "alto" and not accepted(rows, "autorizado"):
        missing.append("autorización expresa de Enric")
    return {"base": a, "objetivo": b, "migracion": migrate, "riesgo": level,
            "archivos": len(delta), "falta": missing, "revisado": reviewed}


def status(opt):
    data = history()
    main, head = sha("main"), sha("HEAD")
    milestones = {}
    seen = set()
    for row in reversed(data):
        t = row["evento"]
        key = (row["base"], row["objetivo"], row["migracion"])
        if t in ("revisado", "corregir", "validado") and "validado" not in milestones:
            if ancestor(row["objetivo"], main):
                milestones.setdefault("revisado", row["objetivo"])
                if t == "validado" and key not in seen:
                    milestones.setdefault("validado", row["objetivo"])
                seen.add(key)
        if t in ("desplegado", "en-uso"):
            milestones.setdefault(t, row["objetivo"])
    if getattr(opt, "periodo", None) in ("semanal","mensual"):
        days = 7 if opt.periodo=="semanal" else 30
        since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)
        edge = since.strftime("%Y%m%dT%H%M%S%fZ")
        window = [r for r in data if r["utc"] >= edge]
        print("Evidencias locales en los últimos", days, "días. No equivalen a actividad del equipo.")
        if not window:
            print("Sin registros locales para el periodo. No inferir resultados.")
        for kind in EVENTS:
            print(kind, len({r["objetivo"] for r in window if r["evento"]==kind}))
        usage = {(r["base"], r["objetivo"], r["migracion"]) for r in data if r["evento"]=="en-uso"}
        missing = {r["objetivo"][:10] for r in window if r["evento"]=="desplegado"
                   and (r["base"], r["objetivo"], r["migracion"]) not in usage}
        print("Versiones sin evidencia de uso vinculada:", ", ".join(sorted(missing)) or "ninguna identificada")
        print("Contrastar con Seguimiento y el resultado del flujo, sin declarar abandono por falta de datos.")
        if opt.periodo=="mensual":
            print("Comparar minutos de dirección, interrupciones, reaperturas, incidencias y coste con la línea base.")
        return
    prev = opt.desde or milestones.get("validado", START)
    a = sha(prev)
    if not ancestor(a, main):
        raise ValueError("Base fuera de main. Verifica el historial y usa estado --desde SHA")
    fork = git("merge-base", main, head)
    changes = paths(a, main)
    work = paths(fork, head)
    commits = git("log", "--first-parent", "-6", "--format=%h %s", a+".."+main).splitlines()
    dirty = git("status", "--short", "--untracked-files=normal").splitlines()
    if getattr(opt,"periodo",None) == "diaria" and a == main and not work and not dirty:
        return
    print("Rama", git("branch", "--show-current") or "(separada)", "HEAD", head)
    print("Registro local compartido por los worktrees de este repositorio")
    for evt in ("revisado","validado","desplegado","en-uso"):
        print(evt, milestones.get(evt, "sin evidencia"))
    print("Comparación main", a, "→", main, "(referencia histórica)" if not opt.desde and "validado" not in milestones else "")
    print("Integraciones en main:", git("rev-list","--count","--first-parent",a+".."+main),
          "· archivos con cambios netos:", len(changes))
    if getattr(opt,"periodo",None) == "entrega":
        print("Base de la rama", fork)
        if work:
            print("Riesgo mínimo en la rama:",risk(work))
        if changes:
            print("Riesgo mínimo de integraciones:",risk(changes))
        print("Validar cada criterio para el SHA final. Este informe no concede aprobación.")
    for msg in commits:
        print(" ",msg)
    for title, items in [("Documentos modificados", [p for p in changes if p.startswith("docs/")]),
                         ("En la rama respecto al punto común con main",work),
                         ("Sin confirmar, incluidos nuevos",dirty)]:
        print(title, len(items))
        for item in items[:6]:
            print(" ",item)
    print("Actualiza las referencias antes de concluir. Las consultas locales no prueban producción.")
    print("Siguiente lectura: docs/DIRECCION.md y docs/SEGUIMIENTO.md")


def check_docs():
    count = 0
    for name in ("AGENTS.md","docs/DIRECCION.md","docs/SEGUIMIENTO.md"):
        p = ROOT / name
        for link in re.findall(r"\]\(([^)]+)\)",p.read_text(encoding="utf-8")):
            if "://" in link or link.startswith("#"):
                continue
            target = (p.parent / link.split("#")[0]).resolve()
            if not target.is_relative_to(ROOT) or not target.exists():
                raise ValueError("Enlace inválido en %s: %s" % (name,link))
            count += 1
    if "@AGENTS.md" not in (ROOT/"CLAUDE.md").read_text(encoding="utf-8").splitlines():
        raise ValueError("Falta la importación de AGENTS.md en CLAUDE.md")
    print("Referencias locales comprobadas:",count,"· importación declarada")


def control(opt):
    for ref in (opt.base,opt.objetivo):
        if not re.fullmatch("[a-f0-9]{7,40}",ref):
            raise ValueError("El control exige dos hashes explícitos. No admite ramas móviles")
    a,b = sha(opt.base),sha(opt.objetivo)
    rows = history()
    res = assess(a,b,opt.riesgo,opt.migracion,rows)
    if opt.cmd == "registrar":
        if not opt.evidencia.strip() or len(opt.evidencia)>400:
            raise ValueError("Indica una referencia corta y comprobable sin datos privados")
        if opt.evento == "autorizado":
            if res["riesgo"] != "alto" or not res["revisado"]:
                raise ValueError("Primero deben constar las revisiones de este rango de riesgo alto")
            if opt.confirmo != b:
                raise ValueError("Enric debe confirmar expresamente el SHA completo con --confirmo")
        if opt.evento in ("validado","auditado-ux","autorizado") and not res["archivos"]:
            raise ValueError("El rango no cambia nada: no hay nada que revisar ni autorizar")
        if opt.evento == "en-uso" and not any(
            (r["base"], r["objetivo"], r["migracion"], r["evento"]) == (a, b, opt.migracion, "desplegado")
            for r in rows
        ):
            raise ValueError("Confirma el despliegue de este rango y modo antes de registrar uso")
        record={k:res[k] for k in ("base","objetivo","riesgo","migracion")}
        if opt.evento in REVIEWERS:
            if opt.veredicto not in VERDICTS:
                raise ValueError("Indica con --veredicto lo que dictaminó " + REVIEWERS[opt.evento])
            if opt.veredicto == "bloquear":
                raise ValueError("Un BLOQUEAR no se acepta: registra corregir, arregla y vuelve a revisar")
            record.update(modelo=reviewer_model(opt.evento, b), veredicto=opt.veredicto)
        write_event({**record,"evento":opt.evento,"evidencia":opt.evidencia.strip()})
        print("Registrado",opt.evento,b)
        return 0
    print("Riesgo",res["riesgo"],"·",res["archivos"],"archivos ·",a[:10],"→",b[:10])
    if res["falta"]:
        print("PENDIENTE:",", ".join(res["falta"]))
        if not res["revisado"]:
            print("Alcance exacto para los agentes: git diff",a,b)
            print("auditor-ux no ejecuta comandos: guarda ese diff en un archivo temporal y pásale la ruta.")
        return 2
    print("Control de revisión conforme. Siguen vigentes las pruebas y restricciones del proyecto.")
    return 0


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    subs=parser.add_subparsers(dest="cmd", required=True)
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import brain_canal as canal
    modes = subs.add_parser("modo", help="Selector local sin llamadas a modelos")
    modes.add_argument("valor", choices=[*canal.PROFILES,"estado","lista"], nargs="?", default="estado")
    overview = subs.add_parser("estado",help="Revisa main, rama y cambios locales")
    overview.add_argument("--desde")
    overview.add_argument("--periodo",choices=["entrega","diaria","semanal","mensual"])
    subs.add_parser("indice",help="Valida enlaces locales e importación")
    for key in ["control","registrar"]:
        a=subs.add_parser(key)
        a.add_argument("base",help="SHA base, en despliegue el de DEPLOYED")
        a.add_argument("objetivo",help="SHA exacto del candidato")
        a.add_argument("--riesgo",choices=LEVELS,default="bajo")
        a.add_argument("--migracion",action="store_true")
        if key=="registrar":
            a.add_argument("evento",choices=EVENTS,
                           help="corregir y revisado (inspección sin aceptar) anulan las aceptaciones anteriores")
            a.add_argument("--veredicto",choices=VERDICTS,help="Obligatorio en validado y auditado-ux")
            a.add_argument("--evidencia",required=True)
            a.add_argument("--confirmo",help="Solo Enric y para esta versión de riesgo alto")
    opt=parser.parse_args()
    if opt.cmd in ("modo","estado"):
        if opt.cmd == "modo" and opt.valor == "lista":
            for name, cycle in canal.PROFILES.items():
                print(name, "·", " → ".join(cycle))
            return 0
        if opt.cmd == "modo" and opt.valor != "estado":
            canal.switch(opt.valor)
        print("Ejecutor de Brain ·", canal.mode(), "· Opus activo" if (canal.USAGE / "activo").exists() else "")
        if opt.cmd == "modo":
            return 0
    if opt.cmd=="indice":
        check_docs()
    elif opt.cmd=="estado":
        status(opt)
    else:
        return control(opt)
    return 0


if __name__=="__main__":
    try:
        sys.exit(main())
    except (ValueError,OSError,KeyError,TypeError) as err:
        print("No se pudo verificar:",err,file=sys.stderr)
        sys.exit(2)
