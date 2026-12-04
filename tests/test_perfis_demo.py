#!/usr/bin/env python3
"""Carga dos três perfis e do conteúdo do demo (`_seed_demonstracao`).

A função roda no boot do demo público. O teste monta um banco mínimo (uma
comarca, um fórum, uma unidade) em vez de chamar `init_db()` inteiro: a carga
não depende do seed institucional e o custo cai de ~7 s para milissegundos.
"""
import os
import sqlite3
import tempfile
import unittest

import app


class TestPerfisDemo(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="v2-perfis-")
        self.db_antigo = app.DB
        self.demo_antigo = app.DEMO_LOGIN
        app.DB = os.path.join(self.dir, "contatos.db")
        app.DEMO_LOGIN = True
        self.con = sqlite3.connect(app.DB)
        self.con.row_factory = sqlite3.Row
        self.con.executescript(app.SCHEMA)
        # O `init_db()` acrescenta estas colunas por ALTER; o banco mínimo do
        # teste precisa das mesmas colunas que a carga usa.
        self.con.execute(
            "ALTER TABLE usuarios ADD COLUMN ultimo_login TEXT NOT NULL DEFAULT ''")
        self.con.execute(
            "ALTER TABLE usuarios ADD COLUMN ativo INTEGER NOT NULL DEFAULT 1")
        self.con.execute("INSERT INTO comarcas (id, nome) VALUES ('M1','Vitória')")
        self.con.execute(
            "INSERT INTO foruns (id, comarca_id, nome)"
            " VALUES ('F1','M1','Fórum Cível de Vitória')")
        self.con.execute(
            "INSERT INTO unidades (id, forum_id, nome)"
            " VALUES ('U1','F1','Secretaria Inteligente – Cíveis')")
        self.con.commit()

    def tearDown(self):
        self.con.close()
        app.DB = self.db_antigo
        app.DEMO_LOGIN = self.demo_antigo
        import shutil
        shutil.rmtree(self.dir, ignore_errors=True)

    def _linhas(self, sql, args=()):
        return self.con.execute(sql, args).fetchall()

    def test_tres_perfis_e_conteudo(self):
        app._seed_demonstracao(self.con)
        self.con.commit()

        usuarios = {r["usuario"]: r for r in self._linhas(
            "SELECT usuario, admin, demo, aprovado, ativo FROM usuarios")}
        self.assertEqual(set(usuarios),
                         {"demo-admin", "demo-gestor", "demo-visitante"})
        self.assertEqual(
            (usuarios["demo-admin"]["admin"], usuarios["demo-admin"]["demo"]), (1, 1))
        self.assertEqual(
            (usuarios["demo-gestor"]["admin"], usuarios["demo-gestor"]["demo"]), (0, 1))
        self.assertEqual(
            (usuarios["demo-visitante"]["admin"], usuarios["demo-visitante"]["demo"]),
            (0, 1))
        self.assertTrue(all(r["aprovado"] and r["ativo"] for r in usuarios.values()))

        gid = self._linhas(
            "SELECT id FROM usuarios WHERE usuario='demo-gestor'")[0]["id"]
        acessos = self._linhas(
            "SELECT nivel, alvo_id FROM acessos WHERE usuario_id=?", (gid,))
        self.assertEqual([(a["nivel"], a["alvo_id"]) for a in acessos],
                         [("comarca", "M1")])

        pedidos = self._linhas(
            "SELECT nivel, alvo_id, status FROM pedidos ORDER BY id")
        self.assertEqual(len(pedidos), 2)
        self.assertEqual({(p["nivel"], p["alvo_id"]) for p in pedidos},
                         {("comarca", "M1"), ("unidade", "U1")})
        self.assertTrue(all(p["status"] == "pendente" for p in pedidos))

        aid = self._linhas(
            "SELECT id FROM usuarios WHERE usuario='demo-admin'")[0]["id"]
        self.assertEqual(len(self._linhas(
            "SELECT 1 FROM notificacoes WHERE usuario_id=?", (gid,))), 5)
        self.assertEqual(len(self._linhas(
            "SELECT 1 FROM notificacoes WHERE usuario_id=?", (aid,))), 2)

        hist = self._linhas(
            "SELECT acao, autor_nome FROM historico WHERE acao='pedido'")
        self.assertEqual(len(hist), 2)
        self.assertTrue(all(r["autor_nome"] == app.MARCA_DEMO for r in hist))

    def test_idempotente_no_segundo_boot(self):
        app._seed_demonstracao(self.con)
        self.con.commit()
        app._seed_demonstracao(self.con)
        self.con.commit()
        self.assertEqual(self.con.execute(
            "SELECT COUNT(*) FROM usuarios").fetchone()[0], 3)
        self.assertEqual(self.con.execute(
            "SELECT COUNT(*) FROM pedidos").fetchone()[0], 2)
        self.assertEqual(self.con.execute(
            "SELECT COUNT(*) FROM historico WHERE acao='pedido'").fetchone()[0], 2)
        self.assertEqual(self.con.execute(
            "SELECT COUNT(*) FROM notificacoes").fetchone()[0], 7)

    def test_fora_do_demo_nao_toca_o_banco(self):
        app.DEMO_LOGIN = False
        app._seed_demonstracao(self.con)
        self.con.commit()
        self.assertEqual(self.con.execute(
            "SELECT COUNT(*) FROM usuarios").fetchone()[0], 0)
        self.assertEqual(self.con.execute(
            "SELECT COUNT(*) FROM pedidos").fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
