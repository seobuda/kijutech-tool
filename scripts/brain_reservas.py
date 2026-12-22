"""Reservas locales para hasta tres agentes Claude con archivos disjuntos.

SQLite arbitra en transacciones cortas, nunca durante la llamada de red. El
directorio USAGE/activo existe mientras haya alguna reserva y bloquea las CLI
antiguas. Ante cualquier incoherencia se bloquea: no se recuperan candados de
procesos muertos ni se borran los ajenos.
"""
from __future__ import annotations

from contextlib import closing, contextmanager, suppress
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import unicodedata
import uuid

MAX_ACTIVE = 3
DB_TIMEOUT = 10
GIT_TIMEOUT = 10
DB_NAME = "reservas.sqlite"
GUARD_DIR = "activo"
GUARD_MARK = "guardia"
LOG_NAME = "uso.jsonl"

_SUBTASK = re.compile(r"\w[\w.-]{0,79}")
CASE_ID = re.compile(r"[A-Z][A-Z0-9-]{1,39}")
# Los corchetes son literales: Next.js usa rutas como [accountId].
_BAD_CHARS = re.compile(r'[\x00-\x1f*?<>|":]')
_DEVICE = re.compile(r"(con|prn|aux|nul|com\d|lpt\d)(\..*)?", re.IGNORECASE)
_SCHEMA = (
    "CREATE TABLE IF NOT EXISTS guardia (uuid TEXT NOT NULL)",
    """CREATE TABLE IF NOT EXISTS reservas (
        token TEXT PRIMARY KEY, sesion TEXT NOT NULL UNIQUE,
        pid INTEGER NOT NULL, objetivo TEXT NOT NULL, subtarea TEXT,
        repo TEXT, root TEXT, base TEXT, archivos TEXT, creado TEXT NOT NULL)""",
)


class ReservaError(RuntimeError):
    """Reserva rechazada o estado que exige revision manual."""


def _now():
    return datetime.now(timezone.utc).isoformat()


def _fold(value):
    text = unicodedata.normalize("NFC", str(value)).replace("\\", "/")
    return text.casefold()


def _overlap(first, second):
    return (first == second or first.startswith(second + "/")
            or second.startswith(first + "/"))


# --- Alcance -------------------------------------------------------------

def _git(root, *args):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
    try:
        done = subprocess.run(
            ["git", "-C", str(root), "rev-parse", *args], env=env,
            stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8",
            timeout=GIT_TIMEOUT, check=True)
    except (OSError, UnicodeError, subprocess.SubprocessError) as exc:
        raise ReservaError("No se pudo identificar el repositorio Git o su HEAD.") from exc
    value = done.stdout.rstrip("\r\n")
    if not value:
        raise ReservaError("Git devolvio una identidad de repositorio vacia.")
    return value


def _normalize_file(root, value):
    if not isinstance(value, str) or not value.strip():
        raise ReservaError("Cada archivo debe ser una ruta relativa no vacia.")
    path = value.replace("\\", "/")
    if path.startswith("/") or _BAD_CHARS.search(path):
        raise ReservaError(f"Ruta absoluta, comodin o caracter no admitido: {value!r}")
    parts = [part for part in path.split("/") if part not in ("", ".")]
    if not parts:
        raise ReservaError("No se admite reservar la raiz completa.")
    for part in parts:
        # Windows ignora puntos y espacios finales: serian alias de otra ruta.
        if (part == ".." or part.endswith((".", " ")) or _DEVICE.fullmatch(part)
                or part.casefold() == ".git"):
            raise ReservaError(f"Componente de ruta no admitido: {value!r}")
    candidate = root.joinpath(*parts)
    try:
        resolved = candidate.resolve(strict=False)
    except (OSError, RuntimeError, ValueError) as exc:
        raise ReservaError(f"No se pudo resolver la ruta: {value!r}") from exc
    if _fold(resolved) != _fold(candidate):
        raise ReservaError(f"La ruta atraviesa un enlace o alias: {value!r}")
    return _fold("/".join(parts))


def make_scope(root, subtask, files):
    """Valida el alcance; root debe ser la raiz del worktree."""
    if not isinstance(subtask, str) or not _SUBTASK.fullmatch(subtask):
        raise ReservaError("Subtarea invalida: use letras, numeros, '.', '_' o '-'.")
    if isinstance(files, (str, bytes)) or not files:
        raise ReservaError("Indique al menos un archivo para la subtarea.")
    try:
        current = Path(root).resolve(strict=True)
        top = Path(_git(current, "--show-toplevel")).resolve(strict=True)
        common = (current / _git(current, "--git-common-dir")).resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        if isinstance(exc, ReservaError):
            raise
        raise ReservaError("No se pudo resolver la raiz del repositorio.") from exc
    # Desde un subdirectorio, las rutas relativas serian ambiguas.
    if _fold(current) != _fold(top):
        raise ReservaError("Ejecute desde la raiz del repositorio para reservar archivos.")
    return {
        "repo": str(common),
        "root": str(top),
        "base": _git(top, "--verify", "HEAD"),
        "subtask": subtask,
        "files": sorted({_normalize_file(top, item) for item in files}),
    }


def _session_key(case, scope):
    if scope is None:
        return f"caso-{case}"
    identity = json.dumps(
        [_fold(scope["repo"]), _fold(case), _fold(scope["subtask"])],
        ensure_ascii=False)
    return "scope-" + hashlib.sha256(identity.encode("utf-8")).hexdigest()[:40]


# --- Base de datos y guardia ---------------------------------------------

@contextmanager
def _transaction(usage, on_abort=None):
    """BEGIN IMMEDIATE breve; on_abort corre aun con el bloqueo tomado."""
    try:
        usage.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(
                str(usage / DB_NAME), timeout=DB_TIMEOUT,
                isolation_level=None)) as db:
            db.row_factory = sqlite3.Row
            try:
                db.execute("BEGIN IMMEDIATE")
                yield db
                db.execute("COMMIT")
            except BaseException:
                # Sin transaccion abierta el resultado es incierto: no tocar nada.
                if db.in_transaction:
                    if on_abort:
                        on_abort()
                    db.execute("ROLLBACK")
                raise
    except (sqlite3.Error, OSError) as exc:
        raise ReservaError(
            f"Registro de reservas no disponible ({type(exc).__name__}); "
            "revise el estado local.") from exc


def _state(db, usage):
    """Devuelve las reservas solo si DB y guardia son coherentes."""
    for statement in _SCHEMA:
        db.execute(statement)
    guards = db.execute("SELECT uuid FROM guardia").fetchall()
    rows = db.execute("SELECT * FROM reservas").fetchall()
    guard = usage / GUARD_DIR
    if not guards and not rows:
        if os.path.lexists(guard):
            raise ReservaError(
                "Opus ocupado: hay una llamada antigua activa o un candado sin registro; "
                "no se elimina automaticamente.")
        return []
    if len(guards) != 1 or not rows or len(rows) > MAX_ACTIVE:
        raise ReservaError("Registro de reservas incoherente; requiere revision manual.")
    try:
        valid = (not guard.is_symlink()
                 and os.listdir(guard) == [GUARD_MARK]
                 and not (guard / GUARD_MARK).is_symlink()
                 and (guard / GUARD_MARK).read_text("ascii") == guards[0]["uuid"])
    except (OSError, UnicodeError):
        valid = False
    if not valid:
        raise ReservaError("El candado activo no coincide con el registro; revise manualmente.")
    return rows


def _row_files(row):
    """None indica reserva exclusiva; cualquier dato parcial es corrupcion."""
    fields = [row[name] for name in ("subtarea", "repo", "root", "base", "archivos")]
    if all(value is None for value in fields):
        return None
    try:
        files = json.loads(row["archivos"])
    except (TypeError, ValueError):
        files = None
    if (not all(isinstance(value, str) and value for value in fields)
            or not isinstance(files, list) or not files
            or not all(isinstance(item, str) and item for item in files)):
        raise ReservaError("Reserva activa corrupta; requiere revision manual.")
    return files


def _check_conflicts(rows, session_key, scope):
    parsed = [(row, _row_files(row)) for row in rows]
    if len(rows) >= MAX_ACTIVE:
        raise ReservaError(
            f"Opus ocupado: ya hay {MAX_ACTIVE} agentes activos; espere a que termine uno.")
    for row, files in parsed:
        if row["sesion"] == session_key:
            raise ReservaError(
                "Opus ocupado: ese objetivo y subtarea ya tienen una llamada en curso.")
        if scope is None or files is None:
            raise ReservaError(
                "Opus ocupado: una llamada sin alcance es exclusiva y hay otra en curso.")
        same_repo = _fold(row["repo"]) == _fold(scope["repo"])
        for mine in scope["files"]:
            for other in files:
                # La ruta fisica cubre repos y worktrees anidados.
                if (same_repo and _overlap(mine, other)) or _overlap(
                        _fold(Path(scope["root"], mine)),
                        _fold(Path(row["root"], other))):
                    raise ReservaError(
                        f"Opus ocupado: archivo ya reservado por otro agente: {mine}")


def _acquire(usage, case, session_key, scope):
    token = uuid.uuid4().hex
    guard = usage / GUARD_DIR
    created = False

    def undo_guard():
        if created:
            with suppress(OSError):
                (guard / GUARD_MARK).unlink(missing_ok=True)
                guard.rmdir()

    with _transaction(usage, undo_guard) as db:
        rows = _state(db, usage)
        _check_conflicts(rows, session_key, scope)
        if not rows:
            guard_id = uuid.uuid4().hex
            # mkdir es atomico frente a las CLI antiguas. Si el proceso muere
            # antes de COMMIT, queda un candado sin registro que bloquea.
            guard.mkdir()
            created = True
            (guard / GUARD_MARK).write_text(guard_id, "ascii")
            db.execute("INSERT INTO guardia VALUES (?)", (guard_id,))
        details = (None,) * 5 if scope is None else (
            scope["subtask"], scope["repo"], scope["root"], scope["base"],
            json.dumps(scope["files"], ensure_ascii=False))
        db.execute(
            "INSERT INTO reservas (token, sesion, pid, objetivo, subtarea, repo,"
            " root, base, archivos, creado) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (token, session_key, os.getpid(), case, *details, _now()))
    return token


def _release(usage, token):
    with _transaction(usage) as db:
        rows = _state(db, usage)
        if token not in [row["token"] for row in rows]:
            raise ReservaError("La reserva propia ya no figura en el registro.")
        db.execute("DELETE FROM reservas WHERE token = ?", (token,))
        if len(rows) == 1:
            db.execute("DELETE FROM guardia")
            # Dentro de la transaccion: un fallo parcial deja estado bloqueante.
            guard = usage / GUARD_DIR
            (guard / GUARD_MARK).unlink()
            guard.rmdir()


# --- API -----------------------------------------------------------------

def _revalidate(scope):
    """Rechaza alcances forjados o anteriores a un cambio de HEAD o de enlaces."""
    if not isinstance(scope, dict) or not all(
            scope.get(key) for key in ("repo", "root", "base", "subtask", "files")):
        raise ReservaError("Alcance incompleto; use make_scope().")
    current = make_scope(scope["root"], scope["subtask"], scope["files"])
    if current != scope:
        raise ReservaError("El alcance no coincide con el repositorio actual; vuelva a crearlo.")
    return current


@contextmanager
def reserve(usage, record, scope=None):
    """Mantiene la reserva y agrega token y session_key a record.

    Sin scope es exclusiva global. No registra eventos: usar event().
    """
    usage = Path(usage)
    case = record.get("case")
    if not isinstance(case, str) or not CASE_ID.fullmatch(case):
        raise ReservaError("Identificador de objetivo invalido.")
    if scope is not None:
        scope = _revalidate(scope)
    session_key = _session_key(case, scope)
    token = _acquire(usage, case, session_key, scope)
    try:
        record.update(token=token, session_key=session_key)
        yield record
    finally:
        _release(usage, token)


def event(usage, record, name):
    """Agrega un evento JSONL serializado; record no debe incluir el prompt."""
    usage = Path(usage)
    entry = {**record, "event": name, "at": _now()}
    if "subtask" not in record:
        # Las llamadas sin alcance conservan el formato historico.
        entry.pop("token", None)
        entry.pop("session_key", None)
    line = (json.dumps(entry, ensure_ascii=False) + "\n").encode("utf-8")
    with _transaction(usage):
        with open(usage / LOG_NAME, "a+b", buffering=0) as log:
            size = log.seek(0, os.SEEK_END)
            if size:
                log.seek(-1, os.SEEK_END)
                if log.read(1) != b"\n":
                    line = b"\n" + line
            try:
                if log.write(line) != len(line):
                    raise OSError("escritura incompleta")
                os.fsync(log.fileno())
            except BaseException:
                with suppress(OSError):
                    log.truncate(size)
                raise
