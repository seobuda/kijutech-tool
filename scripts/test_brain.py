"""Pruebas administrativas aisladas. Sin red, Claude, despliegues ni datos del equipo."""
from contextlib import redirect_stdout
import importlib.util
import io
import json
from pathlib import Path
import subprocess as sp
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent


def module(name):
    spec = importlib.util.spec_from_file_location(name, HERE / (name + ".py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


brain = module("brain")
worker = module("encargo-claude")


class Fixture(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        for mod in (brain,worker):
            p = patch.object(mod,"ROOT",self.root)
            p.start()
            self.addCleanup(p.stop)
        self.git("init","-b","main")
        self.agent("revisor-codigo","claude-sonnet-5-6")
        self.agent("auditor-ux","fable")
        self.base = self.commit("README.md")
        self.target = self.commit("lib/ejemplo.ts")

    def agent(self,name,model):
        f = self.root/".claude"/"agents"/(name+".md")
        f.parent.mkdir(exist_ok=True,parents=True)
        f.write_text("---\nname: "+name+"\nmodel: "+model+"\n---\n",encoding="utf-8")
        self.git("add","--",".claude/agents/"+name+".md")

    def git(self,*args):
        return sp.check_output(["git","-C",str(self.root),"-c","user.name=Prueba F0",
                                "-c","user.email=prueba@example.invalid","-c","commit.gpgsign=false",
                                "-c","core.autocrlf=false",*args],stderr=sp.PIPE, encoding="utf-8").strip()

    def commit(self,name):
        f = self.root/name
        f.parent.mkdir(exist_ok=True,parents=True)
        f.write_text(name+"\n",encoding="utf-8")
        self.git("add","--",name)
        self.git("commit","-qm","Entrega simulada")
        return self.git("rev-parse","HEAD")

    def check(self,event=None,a=None,b=None,migrate=False,level="bajo",confirm=None,verdict="aprobar"):
        opts=SimpleNamespace(base=a or self.base, objetivo=b or self.target, veredicto=verdict,
                             migracion=migrate,riesgo=level,cmd="registrar" if event else "control",
                             evento=event,confirmo=confirm,evidencia="Caso ficticio")
        with redirect_stdout(io.StringIO()):
            return brain.control(opts)

    def test_hex_prefix_is_an_object_not_a_ref(self):
        prefix = self.base[:9]
        self.git("tag", prefix, self.target)
        self.git("branch", prefix, self.target)
        self.git("tag", "main", self.base)
        self.assertEqual(brain.sha("main"), self.target)
        self.assertEqual(brain.sha(prefix), self.base)
        self.assertEqual(brain.sha(self.base), self.base)
        with self.assertRaises(ValueError):
            brain.sha(self.git("rev-parse", "HEAD^{tree}"))
        with patch.object(brain, "git", return_value=self.base + "\n" + self.target):
            with self.assertRaises(ValueError):
                brain.sha(prefix)

    def test_integration_already_merged(self):
        self.git("switch","-c","feature")
        self.commit("app/pantalla.ts")
        self.git("switch","main")
        self.git("merge","--no-ff","feature","-m","Simulación")
        self.git("switch","feature")
        self.assertEqual(self.git("diff","--name-only","main...HEAD"),"")
        self.assertEqual(brain.paths(self.target,brain.sha("main")),["app/pantalla.ts"])
        (self.root/"nuevo.md").write_text("sin seguimiento",encoding="utf-8")
        with redirect_stdout(io.StringIO()) as out:
            brain.status(SimpleNamespace(desde=self.target))
        self.assertIn("Integraciones en main: 1",out.getvalue())
        self.assertIn("nuevo.md",out.getvalue())

    def test_medium_and_rejection(self):
        self.assertEqual(self.check(),2)
        self.check("validado")
        self.assertEqual(self.check(),0)
        self.check("corregir")
        self.assertEqual(self.check(),2)

    def test_design_change_in_any_area_requires_ux_audit(self):
        t = self.commit("app/(dashboard)/dashboard/seo/page.tsx")
        self.check("validado",b=t)
        self.assertEqual(self.check(b=t),2)
        self.check("auditado-ux",b=t)
        self.assertEqual(self.check(b=t),0)
        self.check("corregir",b=t)
        self.check("validado",b=t)
        self.assertEqual(self.check(b=t),2)

    def test_what_counts_as_design(self):
        for f in ["app/globals.css","app/(dashboard)/dashboard/operaciones/x.tsx","components/app-shell/nav.ts",
                  "components/ui/card.tsx","lib/ads/glossary.ts","lib/seo/format.ts","lib/ads/hoy-views.ts",
                  "modules/seo/manifest.json","app/share/[token]/page.tsx"]:
            self.assertTrue(brain.touches_ui([f]),f)
        for f in ["app/api/x/route.ts","lib/db/schema.ts","lib/ads/sync.ts","lib/agentes/context.ts","lib/ads/review.ts","docs/ESTADO.md","scripts/deploy.sh"]:
            self.assertFalse(brain.touches_ui([f]),f)

    def test_lib_used_by_a_screen_counts_as_design(self):
        page = self.root/"app"/"panel.tsx"
        page.parent.mkdir()
        page.write_text("import {\n  TABS\n} from '@/lib/ads/vistas';\nimport type { X } from '@/lib/ads/tipos';\n",encoding="utf-8")
        self.git("add",".")
        self.git("commit","-qm","Pantalla")
        base = self.git("rev-parse","HEAD")
        quiet = self.commit("lib/ads/tipos.ts")
        self.check("validado",a=base,b=quiet)
        self.assertEqual(self.check(a=base,b=quiet,level="medio"),2)  # lib/ads es alto: falta Enric
        self.assertFalse(brain.touches_ui(["lib/ads/tipos.ts"],base,quiet))
        tabs = self.commit("lib/ads/vistas.ts")
        self.assertTrue(brain.touches_ui(["lib/ads/vistas.ts"],base,tabs))
        # A través de un índice que lo reexporta.
        (self.root/"lib"/"ads"/"vistas.ts").write_text("export { A } from '@/lib/ads/catalogo';\n",encoding="utf-8")
        self.git("commit","-qam","Índice")
        self.assertTrue(brain.touches_ui(["lib/ads/catalogo.ts"],self.git("rev-parse","HEAD")))
        # Si el mismo rango deja de usarlo, cuenta igual por la base.
        page.write_text("export {};\n",encoding="utf-8")
        self.git("commit","-qam","Quitar pestañas")
        self.assertTrue(brain.touches_ui(["lib/ads/vistas.ts"],tabs,self.git("rev-parse","HEAD")))

    def test_rejection_applies_with_and_without_migration(self):
        self.check("validado",migrate=True)
        self.check("autorizado",migrate=True,confirm=self.target)
        self.assertEqual(self.check(migrate=True),0)
        self.check("corregir")
        self.assertEqual(self.check(migrate=True),2)

    def test_review_records_model_and_rejects_block_or_builder(self):
        for verdict in ("bloquear",None):
            with self.assertRaises(ValueError):
                self.check("validado",verdict=verdict)
        self.check("validado")
        self.assertEqual(brain.history()[-1]["modelo"],"claude-sonnet-5-6")
        for model in ("claude-opus-5-6","inherit",""):
            self.agent("revisor-codigo",model)
            t = self.commit("lib/otro.ts")
            with self.assertRaises(ValueError):
                self.check("validado",b=t)

    def test_old_record_without_model_is_read_but_not_enough(self):
        self.check("validado")
        path = next(brain.registry().glob("*.json"))
        row = json.loads(path.read_text(encoding="utf-8"))
        del row["modelo"]
        path.write_text(json.dumps(row),encoding="utf-8")
        self.assertEqual(self.check(),2)

    def test_review_survives_merge_and_closing_docs_only(self):
        self.git("switch","-c","feature")
        reviewed = self.commit("lib/nuevo.ts")
        self.check("validado",b=reviewed)
        self.commit("docs/sessions/cierre.md")
        self.git("switch","main")
        self.git("merge","--no-ff","feature","-m","Fusión")
        merged = self.git("rev-parse","HEAD")
        self.assertEqual(self.check(b=merged),0)
        self.check("corregir",b=reviewed)
        self.assertEqual(self.check(b=merged),2)
        self.check("validado",b=merged)
        self.assertEqual(self.check(b=self.commit("lib/colado.ts")),2)

    def test_enric_authorization_is_never_inherited(self):
        t = self.commit("scripts/x.sh")
        self.check("validado",b=t)
        self.check("autorizado",b=t,confirm=t)
        self.assertEqual(self.check(b=t),0)
        self.assertEqual(self.check(b=self.commit("docs/sessions/x.md")),2)

    def test_manual_high_requires_separate_enric(self):
        self.check("validado",level="alto")
        self.assertEqual(self.check(),2)
        with self.assertRaises(ValueError):
            self.check("autorizado",confirm=self.base)
        self.check("autorizado",confirm=self.target)
        self.assertEqual(self.check(),0)
        self.check("corregir")
        self.check("validado")
        self.assertEqual(self.check(),2)

    def test_sensitive_change_cannot_be_downgraded(self):
        t = self.commit("scripts/deploy.sh")
        self.assertEqual(self.check(b=t),2)
        with self.assertRaises(ValueError):
            self.check("autorizado",b=t,confirm=t)
        self.check("validado",b=t)
        self.assertEqual(self.check(b=t),2)
        self.check("autorizado",b=t,confirm=t)
        self.assertEqual(self.check(b=t),0)

    def test_change_in_sha_or_base_requires_new_evidence(self):
        self.check("validado")
        t = self.commit("docs/demo.md")
        self.assertEqual(self.check(b=t),2)
        self.assertEqual(self.check(a=self.target,b=t),0)
        self.check("corregir",a=self.target,b=t)
        self.assertEqual(self.check(a=self.target,b=t),2)

    def test_migration_separate(self):
        self.check("validado")
        self.assertEqual(self.check(migrate=True),2)
        self.check("validado",migrate=True)
        self.assertEqual(self.check(migrate=True),2)
        self.check("autorizado",migrate=True,confirm=self.target)
        self.assertEqual(self.check(migrate=True),0)

    def test_fail_closed_missing_head_divergent_empty(self):
        self.assertEqual(self.check(b=self.base),2)
        for ref in ["main","HEAD","-h","00abca","bad-hash"]:
            with self.assertRaises(ValueError):
                self.check(b=ref)
        with self.assertRaises(ValueError):
            self.check(a=self.target,b=self.base)
        self.assertFalse(brain.registry().exists())

    def test_record_use_after_deployment(self):
        with self.assertRaises(ValueError):
            self.check("en-uso")
        self.check("desplegado")
        self.check("en-uso")
        self.assertEqual(self.check(),2)
        self.assertEqual([x["evento"] for x in brain.history()],["desplegado","en-uso"])

    def test_shared_local_record(self):
        self.check("validado")
        wt=self.root/"otra-copia"
        self.git("worktree","add","--detach",str(wt),self.target)
        original = brain.registry().resolve()
        with patch.object(brain,"ROOT",wt):
            self.assertEqual(original,brain.registry().resolve())
            self.assertEqual(self.check(),0)

    def test_corrupt_record_fails(self):
        self.check("validado")
        next(brain.registry().glob("*.json")).write_text("{",encoding="utf-8")
        with self.assertRaises(ValueError):
            self.check()

    def test_claude_preview(self):
        text = "Comprobar el último salto de versión en el historial sin hacer modificaciones."
        args=["consulta","F0","--sha",self.target,"--texto",text]
        with patch.object(sys,"argv",["test",*args]),redirect_stdout(io.StringIO()) as out:
            self.assertEqual(worker.main(),0)
        self.assertIn("sin guardar ni enviar",out.getvalue())
        self.assertFalse(worker.inbox().is_dir())
        for mode,sha in [("desarrollo",self.target),("correccion",self.target),("consulta",self.base)]:
            with self.assertRaises(ValueError):
                worker.build(mode,"F0",text,sha)
        self.git("switch","-c","fix/uno")
        self.assertIn("regresión",worker.build("correccion","F0",text,self.target))
        (self.root/"otro.md").write_text("pendiente",encoding="utf-8")
        with self.assertRaises(ValueError):
            worker.build("desarrollo","F0",text,self.target)

    def test_local_handoff_and_rework(self):
        self.git("switch","-c","feature/prueba")
        opt=SimpleNamespace(cmd="desarrollo",id="F0",intento=1,guardar=True,sha=self.target,
                            texto="Aislar el caso y comprobar que el resultado coincide con el criterio.")
        with redirect_stdout(io.StringIO()) as out:
            worker.run(opt)
            with self.assertRaises(ValueError):
                worker.run(opt)
            opt.intento=2
            with self.assertRaises(ValueError):
                worker.run(opt)
            opt.intento=1
            opt.cmd="respuesta"
            opt.sha=self.commit("app/prueba.ts")
            worker.run(opt)
            opt.cmd="leer"
            worker.run(opt)
            opt.cmd="correccion"
            opt.intento=2
            worker.run(opt)
            worker.run(SimpleNamespace(cmd="listar"))
        self.assertIn("sin valor de aprobación",out.getvalue())
        self.assertIn("F0 2",out.getvalue())
        self.assertEqual(brain.history(),[])

    def test_local_handoff_rejects_other_branch(self):
        opt=SimpleNamespace(cmd="consulta",id="F0",intento=1,guardar=True,sha=self.target,
                            texto="Comprueba si hay ramas divergentes antes de registrar la entrega.")
        with redirect_stdout(io.StringIO()):
            worker.run(opt)
        self.git("switch","-c","feature/distinta")
        opt.cmd="respuesta"
        with self.assertRaises(ValueError):
            worker.run(opt)
        for key in ["../prueba", "a/b", ""]:
            with self.assertRaises(ValueError):
                worker.valid_key(key)

    def test_observed_deployment_does_not_clear_rejection(self):
        target = self.commit("docs/mensaje.md")
        self.check("corregir", a=self.target, b=target)
        self.check("desplegado", a=self.target, b=target)
        self.assertEqual(self.check(a=self.target, b=target), 2)
        self.check("en-uso", a=self.target, b=target)
        self.assertEqual(self.check(a=self.target, b=target), 2)
        self.check("validado", a=self.target, b=target)
        self.assertEqual(self.check(a=self.target, b=target), 0)

    def test_usage_must_match_deployment_range_and_migration(self):
        target = self.commit("docs/alcance.md")
        self.check("desplegado", b=target)
        with self.assertRaises(ValueError):
            self.check("en-uso", b=target, migrate=True)
        with self.assertRaises(ValueError):
            self.check("en-uso", a=self.target, b=target)
        self.check("en-uso", b=target)

    def test_read_only_reply_cannot_follow_a_different_version(self):
        opt = SimpleNamespace(cmd="consulta", id="F0", intento=1, guardar=True, sha=self.target,
                              texto="Analiza la versión indicada sin editar ningún archivo del repositorio.")
        with redirect_stdout(io.StringIO()):
            worker.run(opt)
            opt.cmd = "respuesta"
            opt.sha = self.commit("docs/cambio.md")
            with self.assertRaises(ValueError):
                worker.run(opt)
        self.assertEqual(list(worker.inbox().glob("*.respuesta.json")), [])

    def test_deploy_contract(self):
        s=(HERE/"deploy.sh").read_text(encoding="utf-8")
        self.assertIn("scripts/brain.py control",s)
        self.assertIn("echo '$MAIN_SHA $(date", s)
        self.assertIn('"$(current_base)" == "$MAIN_SHA"', s)
        self.assertIn('BRAIN_OPTS+=(--migracion)',s)
        self.assertLess(s.index("\ncheck_review\n"), s.index('MARK='))
        self.assertLess(s.index("scripts/test_brain.py"), s.index("\ncheck_review\n"))
        guard = s[s.index('check_upload() {'):].split('\n}', 1)[0]
        self.assertIn('observed="$(current_base)"', guard)
        self.assertIn('if [[ "$observed" != "$BASE_SHA" ]]', guard)
        self.assertIn('exit 1', guard)
        self.assertTrue(guard.rstrip().endswith('check_review'))
        before_backup, backup = s.split('STAMP="$(date', 1)
        self.assertIn('\ncheck_upload\n', before_backup)
        before_upload = backup.split('scp -i', 1)[0]
        self.assertIn('\n  check_upload\nfi\n', before_upload)
        self.assertLess(before_upload.index('gzip -t'), before_upload.index('\n  check_upload\n'))
        self.assertIn('git archive "$MAIN_SHA"',s)
        self.assertIn('kijutech.tgz" "$MAIN_SHA"',s)
        self.assertNotIn("git archive main",s)
        self.assertIn('scripts/rollback.sh',s)
        self.assertIn('registrar "$BASE_SHA" "$MAIN_SHA" desplegado',s)
        self.assertLess(s.rindex('scripts/run-scenarios.sh'),s.rindex('registrar "$BASE_SHA"'))
        self.assertLess(s.rindex('registrar "$BASE_SHA"'),s.rindex("notify_sistema ok"))

    def test_daily_silent_and_delivery_even_after_merge(self):
        test = SimpleNamespace(desde=self.target,periodo="diaria")
        with redirect_stdout(io.StringIO()) as out:
            brain.status(test)
        self.assertEqual(out.getvalue(),"")
        test.desde=self.base
        test.periodo="entrega"
        with redirect_stdout(io.StringIO()) as out:
            brain.status(test)
        self.assertIn("Riesgo mínimo de integraciones: medio",out.getvalue())

    def test_reports_distinguish_release_from_usage(self):
        self.check("desplegado")
        with redirect_stdout(io.StringIO()) as out:
            brain.status(SimpleNamespace(periodo="semanal"))
        self.assertIn(self.target[:10],out.getvalue())
        self.check("en-uso")
        with redirect_stdout(io.StringIO()) as out:
            brain.status(SimpleNamespace(periodo="mensual"))
        self.assertIn("ninguna identificada",out.getvalue())
        self.assertIn("línea base",out.getvalue())

    def test_malformed_evidence_is_not_validation(self):
        self.check("validado")
        path=next(brain.registry().glob("*.json"))
        row=json.loads(path.read_text(encoding="utf-8"))
        del row["evidencia"]
        path.write_text(json.dumps(row),encoding="utf-8")
        with self.assertRaises(ValueError):
            self.check()


if __name__=="__main__":
    unittest.main(verbosity=2)
