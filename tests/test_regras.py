#!/usr/bin/env python3
"""Regras de negócio do v2 travadas em teste (stdlib unittest).

Roda contra o servidor local: python3 -m unittest tests.test_regras
Exige o servidor no ar (http://localhost:8000).
"""
import hashlib
import json
import os
import sqlite3
import unittest
import urllib.error
import urllib.request

import app

# BASE_API permite rodar a suíte contra outra porta sem derrubar o servidor
# que já estiver na 8000 (por exemplo, o demo local aberto pelo dono).
BASE = os.environ.get("BASE_API", "http://localhost:8000")
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(RAIZ, "contatos.db")
BACKUPS = os.path.join(RAIZ, "backups")


def api(method, path, corpo=None, token=None):
    req = urllib.request.Request(
        BASE + path, method=method,
        data=json.dumps(corpo or {}).encode("utf-8"),
        headers={"Content-Type": "application/json", **(
            {"X-Admin-Token": token} if token else {})})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode("utf-8") or "{}")
        except Exception:
            return e.code, {}


def notif_marco():
    """Maior id de notificação antes do teste: marco para apagar só o que ele criar."""
    con = sqlite3.connect(DB)
    try:
        return con.execute("SELECT COALESCE(MAX(id), 0) FROM notificacoes").fetchone()[0]
    finally:
        con.close()


def notif_limpar(marco):
    """Apaga exatamente as notificações criadas depois do marco.

    Notificação é efeito colateral de pedido aprovado/recusado: sem isso o
    banco acumula avisos de teste (badge de não lidas no admin).
    """
    con = sqlite3.connect(DB)
    try:
        ids = [r[0] for r in con.execute(
            "SELECT id FROM notificacoes WHERE id > ?", (marco,))]
        for i in ids:
            con.execute("DELETE FROM notificacoes WHERE id = ?", (i,))
        con.commit()
        return len(ids)
    finally:
        con.close()


class TestIdsGlobais(unittest.TestCase):
    def test_prefixos(self):
        con = sqlite3.connect(DB)
        for tab, pre in [("comarcas", "M"), ("foruns", "F"),
                         ("unidades", "U"), ("setores", "S"),
                         ("contatos", "C")]:
            maus = [r[0] for r in con.execute(
                f"SELECT id FROM {tab}").fetchall()
                if not str(r[0]).startswith(pre)]
            self.assertEqual(maus, [], f"{tab} com id fora do padrão")
        con.close()

    def test_sem_orfaos(self):
        con = sqlite3.connect(DB)
        self.assertEqual(con.execute(
            "SELECT COUNT(*) FROM setores s LEFT JOIN unidades u "
            "ON u.id=s.unidade_id WHERE u.id IS NULL").fetchone()[0], 0)
        self.assertEqual(con.execute(
            "SELECT COUNT(*) FROM contatos t LEFT JOIN setores s "
            "ON s.id=t.setor_id WHERE s.id IS NULL").fetchone()[0], 0)
        con.close()


class TestPedido(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        st, corpo = api("POST", "/api/login",
                        {"usuario": "admin", "senha": "admin123"})
        assert st == 200, corpo
        cls.tok = corpo["token"]

    def test_sem_sessao_401(self):
        st, _ = api("POST", "/api/pedidos", {"nome": "X"})
        self.assertEqual(st, 401)

    def test_conta_sem_nome_400(self):
        # O nome vem do cadastro, não do corpo do pedido: conta sem nome e
        # sem sobrenome não pede acesso — a tela manda completar o cadastro.
        con = sqlite3.connect(DB)
        anterior = con.execute(
            "SELECT nome FROM usuarios WHERE usuario='admin'").fetchone()[0]
        try:
            con.execute("UPDATE usuarios SET nome='' WHERE usuario='admin'")
            con.commit()
            st, corpo = api("POST", "/api/pedidos", {}, token=self.tok)
            self.assertEqual(st, 400)
            self.assertIn("cadastro", corpo.get("erro", ""))
        finally:
            con.execute("UPDATE usuarios SET nome=? WHERE usuario='admin'",
                        (anterior,))
            con.commit()
            con.close()

        # --- primeiro acesso: conta nova (sem nome) precisa completar o
        # cadastro — o pedido responde 400, a escrita em contato é barrada e o
        # POST /api/me/nome normaliza o nome e fecha o cadastro. ---
        con = sqlite3.connect(DB)
        con.row_factory = sqlite3.Row
        marco = notif_marco()
        uid_novo = None
        try:
            con.execute(
                "DELETE FROM acessos WHERE usuario_id IN "
                "(SELECT id FROM usuarios WHERE lower(email)=?)",
                ("t-cadastro@exemplo.jus.br",))
            con.execute("DELETE FROM usuarios WHERE lower(email)=?",
                        ("t-cadastro@exemplo.jus.br",))
            con.commit()
            linha, motivo = app.usuario_google(con, "t-cadastro@exemplo.jus.br", "")
            self.assertIsNone(motivo)
            uid_novo = linha["id"]
            con.execute("UPDATE usuarios SET senha_sha256=? WHERE id=?",
                        (app.gerar_hash("senha-teste-123"), uid_novo))
            con.commit()
            st, sess = api("POST", "/api/login",
                           {"usuario": linha["usuario"],
                            "senha": "senha-teste-123"})
            self.assertEqual(st, 200, sess)
            tok = sess["token"]

            st, me = api("GET", "/api/me", token=tok)
            self.assertEqual((st, me["precisa_nome"], me["escopo"],
                              me["perfil"]["papel"]),
                             (200, True, [], "Visitante"))

            # antes do cadastro: pedir acesso responde 400 e a escrita em
            # contato é barrada (sem escopo).
            st, _ = api("POST", "/api/pedidos", {}, token=tok)
            self.assertEqual(st, 400)
            contato_qualquer = con.execute(
                "SELECT id FROM contatos ORDER BY id LIMIT 1").fetchone()[0]
            st, _ = api("PUT", f"/api/contatos/{contato_qualquer}",
                        {"nome": "X"}, token=tok)
            self.assertEqual(st, 403)

            # o cadastro normaliza espaços e o precisa_nome desaparece.
            st, corpo = api("POST", "/api/me/nome",
                            {"nome": "  Nome   Sobrenome "}, token=tok)
            self.assertEqual(st, 200, corpo)
            self.assertEqual(corpo["nome"], "Nome Sobrenome")
            st, me = api("GET", "/api/me", token=tok)
            self.assertEqual((me["precisa_nome"], me["nome"]),
                             (False, "Nome Sobrenome"))
        finally:
            if uid_novo:
                con.execute("DELETE FROM acessos WHERE usuario_id=?", (uid_novo,))
                con.execute("DELETE FROM pedidos WHERE lower(email)=?",
                            ("t-cadastro@exemplo.jus.br",))
                con.execute("DELETE FROM usuarios WHERE id=?", (uid_novo,))
            con.commit()
            con.close()
            notif_limpar(marco)

    def test_admin_pede_admin_400(self):
        st, corpo = api("POST", "/api/pedidos",
                        {"nome": "T", "admin": True}, token=self.tok)
        self.assertEqual(st, 400)

    def test_cadeia_completa_com_limpeza(self):
        # Este teste verifica a aprovação automática do pedido; no modo
        # somente leitura (SIMULACAO_AUTO_APROVAR=0) o pedido fica pendente
        # por projeto, então ele não se aplica.
        if os.environ.get("SIMULACAO_AUTO_APROVAR") != "1":
            raise unittest.SkipTest(
                "roda com o servidor em SIMULACAO_AUTO_APROVAR=1 "
                "(modo de avaliação)")
        pid = None
        marco = notif_marco()
        st, corpo = api(
            "POST", "/api/pedidos",
            {"motivo": "teste",
             "nivel": "setor", "alvo_id": "S1"}, token=self.tok)
        self.assertEqual(st, 201, corpo)
        try:
            pid = corpo["id"]
            con = sqlite3.connect(DB)
            ped = con.execute(
                "SELECT nivel, alvo_id, comarca_id, status, nome FROM pedidos "
                "WHERE id=?", (pid,)).fetchone()
            # O nome do pedido é o do cadastro da conta, nunca um campo do corpo.
            self.assertEqual(tuple(ped), ("setor", "S1", "M2", "aprovado",
                                          "Administrador"))
            ac = con.execute(
                "SELECT nivel, alvo_id FROM acessos WHERE usuario_id=1 "
                "AND nivel='setor'").fetchall()
            self.assertIn(("setor", "S1"), [tuple(r) for r in ac])
            con.close()
            # aprovar de novo deve falhar (não está mais pendente)
            st2, _ = api("POST", f"/api/pedidos/{pid}/aprovar",
                         {}, token=self.tok)
            self.assertEqual(st2, 404)
        finally:
            # Limpeza do que este teste criou: o pedido (pid) e o acesso
            # (1, setor, S1) concedido pela aprovação automática dele.
            # O DELETE do acesso é condicionado à existência do pedido
            # aprovado — sem pedido, nada é tocado (sem DELETE por padrão).
            con = sqlite3.connect(DB)
            if pid:
                n = con.execute(
                    "DELETE FROM acessos WHERE usuario_id=1 "
                    "AND nivel='setor' AND alvo_id='S1' "
                    "AND EXISTS (SELECT 1 FROM pedidos WHERE id=? "
                    "AND status='aprovado' AND nivel='setor' "
                    "AND alvo_id='S1')", (pid,)).rowcount
                con.execute("DELETE FROM pedidos WHERE id=?", (pid,))
                assert n <= 1, f"limpeza atingiu {n} acessos"
            con.commit()
            con.close()
            notif_limpar(marco)


class TestHeranca(unittest.TestCase):
    def test_unidade_cobre_setor_sem_vazar(self):
        con = sqlite3.connect(DB)
        con.execute("INSERT INTO usuarios (usuario, senha_sha256, aprovado,"
                    " admin, email) VALUES ('t_regra','x',1,0,'t@t.com')")
        uid = con.execute("SELECT id FROM usuarios WHERE usuario='t_regra'"
                          ).fetchone()[0]
        try:
            u2 = con.execute("SELECT id FROM unidades WHERE forum_id='F1' "
                             "LIMIT 1").fetchone()[0]
            s1 = con.execute("SELECT id FROM setores WHERE unidade_id=? "
                             "LIMIT 1", (u2,)).fetchone()[0]
            u3 = con.execute("SELECT id FROM unidades WHERE id != ? "
                             "LIMIT 1", (u2,)).fetchone()[0]
            con.execute("INSERT INTO acessos (usuario_id, nivel, alvo_id) "
                        "VALUES (?, 'unidade', ?)", (uid, u2))
            con.row_factory = sqlite3.Row
            h = handler_regras()
            self.assertTrue(h._cobre(con, uid, "setor", s1))
            self.assertTrue(h._cobre(con, uid, "unidade", u2))
            self.assertFalse(h._cobre(con, uid, "unidade", u3))
            self.assertFalse(h._cobre(con, uid, "forum", "F1"))
        finally:
            con.execute("DELETE FROM acessos WHERE usuario_id=?", (uid,))
            con.execute("DELETE FROM usuarios WHERE id=?", (uid,))
            con.commit()
            con.close()


def handler_regras():
    """Instância mínima do Handler para exercitar _cadeia/_pais/_cobre sem HTTP."""
    import sys
    import types
    sys.path.insert(0, RAIZ)
    src = open(os.path.join(RAIZ, "app.py"), encoding="utf-8").read().replace(
        'if __name__ == "__main__":', "if False:")
    g = {"__name__": "x", "__file__": "app.py"}
    exec(compile(src, "app.py", "exec"), g)  # noqa: S102
    h = types.SimpleNamespace()
    for m in ("_user", "_escopo", "_pais", "_cobre", "_cadeia"):
        setattr(h, m, g["Handler"].__dict__[m].__get__(h, type(h)))
    return h


class TestHerancaSede(unittest.TestCase):
    """Unidade sem fórum (estrutura central) também herda acesso.

    O caso com fórum está em TestHeranca; este é o que faltava: o INNER JOIN
    em foruns fazia `_cadeia` e `_pais` devolverem vazio e o contato da Sede
    só abria para admin.
    """

    def setUp(self):
        self.con = sqlite3.connect(DB)
        self.con.execute("DELETE FROM usuarios WHERE usuario='t_sede'")
        self.con.execute(
            "INSERT INTO usuarios (usuario, senha_sha256, aprovado, admin, email)"
            " VALUES ('t_sede','x',1,0,'t-sede@exemplo.jus.br')")
        self.uid = self.con.execute(
            "SELECT id FROM usuarios WHERE usuario='t_sede'").fetchone()[0]
        self.con.commit()
        self.con.row_factory = sqlite3.Row
        self.h = handler_regras()

    def tearDown(self):
        self.con.execute("DELETE FROM acessos WHERE usuario_id=?", (self.uid,))
        self.con.execute("DELETE FROM usuarios WHERE id=?", (self.uid,))
        self.con.commit()
        self.con.close()

    def _setor(self):
        r = self.con.execute(
            "SELECT s.id AS s, u.id AS u, COALESCE(u.comarca_id,'') AS c"
            " FROM setores s JOIN unidades u ON u.id=s.unidade_id"
            " JOIN contatos ct ON ct.setor_id=s.id"
            " WHERE u.forum_id IS NULL ORDER BY s.id LIMIT 1").fetchone()
        self.assertIsNotNone(r, "a base precisa ter unidade sem fórum")
        return r

    def test_cadeia_do_setor_sem_forum_vem_da_unidade(self):
        r = self._setor()
        c, f, u, s = self.h._cadeia(self.con, setor_id=r["s"])
        self.assertIsNone(f, "unidade sem fórum não empresta fórum para a cadeia")
        self.assertEqual((u, s), (r["u"], r["s"]))
        self.assertEqual(c, r["c"], "a comarca tem de vir da própria unidade")

    def test_acesso_na_unidade_sem_forum_cobre_o_setor(self):
        r = self._setor()
        tipo = self.con.execute("SELECT tipo FROM comarcas WHERE id=?",
                                (r["c"],)).fetchone()[0]
        self.assertEqual(str(tipo).upper(), "ORGAO")
        # A Sede é raiz pedível como qualquer comarca: 'comarca' em M1 libera
        # a unidade e o setor abaixo; o que muda é só o rótulo (órgão).
        self.con.execute(
            "INSERT INTO acessos (usuario_id, nivel, alvo_id)"
            " VALUES (?,'comarca',?)", (self.uid, r["c"]))
        self.con.commit()
        self.assertTrue(self.h._cobre(self.con, self.uid, "unidade", r["u"]))
        self.assertTrue(self.h._cobre(self.con, self.uid, "setor", r["s"]))
        self.assertEqual(app.rotulo_nivel_escopo(
            {"nivel": "comarca", "nome": "Sede Administrativa", "orgao": True}),
            "órgão")
        self.con.execute("DELETE FROM acessos WHERE usuario_id=?", (self.uid,))
        self.con.execute(
            "INSERT INTO acessos (usuario_id, nivel, alvo_id)"
            " VALUES (?,'unidade',?)", (self.uid, r["u"]))
        self.con.commit()
        self.assertTrue(self.h._cobre(self.con, self.uid, "setor", r["s"]))
        outro = self.con.execute(
            "SELECT id FROM setores WHERE unidade_id != ? LIMIT 1",
            (r["u"],)).fetchone()[0]
        self.assertFalse(self.h._cobre(self.con, self.uid, "setor", outro),
                         "acesso numa unidade não pode valer para outra")


class TestContagens(unittest.TestCase):
    """Lista plana, árvore e banco têm de contar a mesma coisa.

    Foi essa divergência que escondeu os 286 contatos da estrutura central
    fora da `/api/contatos`.
    """

    def test_lista_plana_soma_a_arvore_e_o_banco(self):
        st, hier = api("GET", "/api/hierarquia")
        self.assertEqual(st, 200)
        arvore = sum(m["qtdContatos"] for m in hier["comarcas"])
        st, lista = api("GET", "/api/contatos")
        self.assertEqual(st, 200)
        con = sqlite3.connect(DB)
        try:
            banco = con.execute("SELECT COUNT(*) FROM contatos").fetchone()[0]
        finally:
            con.close()
        self.assertEqual(len(lista), arvore,
                         "a lista plana tem de somar o mesmo que a árvore")
        self.assertEqual(len(lista), banco,
                         "a lista plana tem de trazer todos os contatos do banco")
        self.assertEqual(len({c["id"] for c in lista}), len(lista),
                         "id repetido na lista plana")

    def test_lista_plana_sem_contato_sem_comarca(self):
        st, lista = api("GET", "/api/contatos")
        self.assertEqual(st, 200)
        orfaos = [c["id"] for c in lista
                  if not c.get("comarca") or not c.get("comarca_id")]
        self.assertEqual(orfaos, [],
                         "contato da lista plana sem comarca: o COALESCE caiu")

    def test_comarcas_bate_com_a_lista(self):
        st, comarcas = api("GET", "/api/comarcas")
        self.assertEqual(st, 200)
        st, lista = api("GET", "/api/contatos")
        self.assertEqual(st, 200)
        por_comarca = {}
        for c in lista:
            por_comarca[c["comarca_id"]] = por_comarca.get(c["comarca_id"], 0) + 1
        for m in comarcas:
            self.assertEqual(m["total"], por_comarca.get(m["id"], 0),
                             f"comarca {m['id']} ({m['nome']}) fora de sincronia")


class TestRecusa(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        st, corpo = api("POST", "/api/login",
                        {"usuario": "admin", "senha": "admin123"})
        assert st == 200, corpo
        cls.tok = corpo["token"]

    def _pedido_pendente(self):
        con = sqlite3.connect(DB)
        con.execute(
            "INSERT INTO pedidos (nome, email, usuario_desejado, motivo,"
            " nivel, alvo_id, status)"
            " VALUES ('Recusado T','rec-t@exemplo.jus.br','rect','t','setor','S1','pendente')")
        pid = con.execute("SELECT last_insert_rowid()").fetchone()[0]
        con.commit()
        con.close()
        return pid

    def test_recusa_exige_motivo(self):
        pid = self._pedido_pendente()
        try:
            st, corpo = api("POST", f"/api/pedidos/{pid}/recusar",
                            {"motivo": ""}, token=self.tok)
            self.assertEqual(st, 400)
        finally:
            con = sqlite3.connect(DB)
            con.execute("DELETE FROM pedidos WHERE id=?", (pid,))
            con.commit()
            con.close()

    def test_recusa_com_motivo(self):
        pid = self._pedido_pendente()
        try:
            st, corpo = api("POST", f"/api/pedidos/{pid}/recusar",
                            {"motivo": "escopo errado"}, token=self.tok)
            self.assertEqual(st, 200, corpo)
            con = sqlite3.connect(DB)
            row = con.execute(
                "SELECT status, motivo_recusa FROM pedidos WHERE id=?",
                (pid,)).fetchone()
            con.close()
            self.assertEqual(tuple(row), ("recusado", "escopo errado"))
            st2, _ = api("POST", f"/api/pedidos/{pid}/recusar",
                         {"motivo": "x"}, token=self.tok)
            self.assertEqual(st2, 404)
        finally:
            con = sqlite3.connect(DB)
            con.execute("DELETE FROM pedidos WHERE id=?", (pid,))
            con.commit()
            con.close()


class TestMeusPedidos(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        st, corpo = api("POST", "/api/login",
                        {"usuario": "admin", "senha": "admin123"})
        assert st == 200, corpo
        cls.tok = corpo["token"]
        st, me = api("GET", "/api/me", token=cls.tok)
        assert st == 200, me
        cls.email = me["email"]

    def test_meus_pedidos_mostra_recusa_com_motivo(self):
        marco = notif_marco()
        con = sqlite3.connect(DB)
        con.execute(
            "INSERT INTO pedidos (nome, email, usuario_desejado, motivo,"
            " nivel, alvo_id, status) VALUES ('Eu','" +
            self.email.replace("'", "''") +
            "','admin','t','setor','S1','pendente')")
        pid = con.execute("SELECT last_insert_rowid()").fetchone()[0]
        con.commit()
        con.close()
        try:
            st, _ = api("POST", f"/api/pedidos/{pid}/recusar",
                        {"motivo": "ver depois"}, token=self.tok)
            self.assertEqual(st, 200)
            st, lista = api("GET", "/api/meus-pedidos", token=self.tok)
            self.assertEqual(st, 200)
            item = [p for p in lista if p["id"] == pid]
            self.assertTrue(item)
            self.assertEqual(item[0]["status"], "recusado")
            self.assertEqual(item[0]["motivo_recusa"], "ver depois")
        finally:
            con = sqlite3.connect(DB)
            con.execute("DELETE FROM pedidos WHERE id=?", (pid,))
            con.commit()
            con.close()
            notif_limpar(marco)


class TestBuscaBackup(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        st, corpo = api("POST", "/api/login",
                        {"usuario": "admin", "senha": "admin123"})
        assert st == 200, corpo
        cls.tok = corpo["token"]

    def test_busca_fts_com_highlight(self):
        st, lista = api("GET", "/api/busca?q=atendimento&limite=3", token=self.tok)
        self.assertEqual(st, 200)
        self.assertTrue(lista)
        self.assertIn("<b>", lista[0].get("nome_hl", ""))

    def test_backup_gera_arquivo(self):
        import os as _os
        st, corpo = api("POST", "/api/backup", token=self.tok)
        self.assertEqual(st, 200, corpo)
        arq = corpo.get("arquivo", "")
        self.assertTrue(arq.endswith(".db"))
        caminho = os.path.join(BACKUPS, arq)
        try:
            self.assertTrue(_os.path.isfile(caminho))
            import urllib.request as _url
            req = _url.Request(BASE + "/api/backup/" + arq,
                               headers={"X-Admin-Token": self.tok})
            with _url.urlopen(req) as r:
                self.assertEqual(r.status, 200)
                self.assertTrue(r.read(16).startswith(b"SQLite format 3"))
        finally:
            try:
                _os.remove(caminho)
            except OSError:
                pass

    def test_login_faz_upgrade_para_pbkdf2(self):
        import hashlib as _hl
        velho = _hl.sha256(b"segredo1").hexdigest()
        con = sqlite3.connect(DB)
        con.execute(
            "INSERT INTO usuarios (usuario, senha_sha256, aprovado, email)"
            " VALUES ('tmp-hash',?,1,'tmp-hash@exemplo.jus.br')", (velho,))
        con.commit()
        con.close()
        try:
            st, _ = api("POST", "/api/login",
                        {"usuario": "tmp-hash", "senha": "errada"})
            self.assertEqual(st, 401)
            st, corpo = api("POST", "/api/login",
                            {"usuario": "tmp-hash", "senha": "segredo1"})
            self.assertEqual(st, 200, corpo)
            con = sqlite3.connect(DB)
            novo = con.execute(
                "SELECT senha_sha256 FROM usuarios WHERE usuario='tmp-hash'").fetchone()[0]
            con.close()
            self.assertTrue(novo.startswith("pbkdf2$"))
            st, _ = api("POST", "/api/login",
                        {"usuario": "tmp-hash", "senha": "segredo1"})
            self.assertEqual(st, 200)
        finally:
            con = sqlite3.connect(DB)
            con.execute("DELETE FROM usuarios WHERE usuario='tmp-hash'")
            con.commit()
            con.close()


class TestUsuarios(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # A política de domínio é testada explicitamente no fim do caso; o
        # resto da suíte roda com a entrada aberta, como o demo.
        cls._dominios_originais = app.DOMINIOS_PERMITIDOS
        app.DOMINIOS_PERMITIDOS = set()
        st, corpo = api("POST", "/api/login",
                        {"usuario": "admin", "senha": "admin123"})
        assert st == 200, corpo
        cls.tok = corpo["token"]

    @classmethod
    def tearDownClass(cls):
        app.DOMINIOS_PERMITIDOS = cls._dominios_originais

    def test_lista_e_ativo(self):
        con = sqlite3.connect(DB)
        con.row_factory = sqlite3.Row
        try:
            setor, contato = con.execute(
                "SELECT ct.setor_id AS s, ct.id AS c FROM contatos ct"
                " JOIN setores s ON s.id=ct.setor_id LIMIT 1").fetchone()
            original = con.execute(
                "SELECT nome, cargo, telefone, email, fonte, vigente_desde"
                " FROM contatos WHERE id=?", (contato,)).fetchone()
        finally:
            con.close()
        marco = notif_marco()
        con = sqlite3.connect(DB)
        con.execute(
            "INSERT INTO usuarios (usuario, senha_sha256, aprovado, email)"
            " VALUES ('tmp-rev',?,1,'tmp-rev@exemplo.jus.br')",
            (hashlib.sha256(b"segredo1").hexdigest(),))
        uid = con.execute("SELECT last_insert_rowid()").fetchone()[0]
        con.execute("INSERT INTO acessos (usuario_id, nivel, alvo_id)"
                    " VALUES (?, 'setor', ?)", (uid, setor))
        con.commit()
        con.close()
        try:
            st, lista = api("GET", "/api/usuarios", token=self.tok)
            self.assertEqual(st, 200)
            item = [u for u in lista if u["usuario"] == "tmp-rev"]
            self.assertTrue(item)
            self.assertIn("ultimo_login", item[0])
            self.assertEqual(item[0]["ativo"], 1)

            st, corpo = api("POST", "/api/login",
                            {"usuario": "tmp-rev", "senha": "segredo1"})
            self.assertEqual(st, 200)
            tok_rev = corpo["token"]
            st, _ = api("GET", "/api/me", token=tok_rev)
            self.assertEqual(st, 200)

            st, _ = api("POST", f"/api/usuarios/{uid}/ativo",
                        {"ativo": 0}, token=self.tok)
            self.assertEqual(st, 200)
            # Desativado: o token de quem já estava logado morre na hora — a
            # escrita também, não só a leitura do /api/me.
            st, _ = api("GET", "/api/me", token=tok_rev)
            self.assertEqual(st, 403)
            st, _ = api("PUT", f"/api/contatos/{contato}",
                        {"nome": original["nome"], "cargo": original["cargo"],
                         "telefone": original["telefone"],
                         "email": original["email"]}, token=tok_rev)
            self.assertEqual(st, 403)
            st, _ = api("POST", "/api/login",
                        {"usuario": "tmp-rev", "senha": "segredo1"})
            self.assertEqual(st, 401)

            # Mesma regra no caminho do Google, que não depende de o e-mail ser
            # inédito: conta desativada não ganha sessão.
            con = sqlite3.connect(DB)
            con.row_factory = sqlite3.Row
            try:
                linha, motivo = app.usuario_google(
                    con, "tmp-rev@exemplo.jus.br")
            finally:
                con.close()
            self.assertIsNone(linha)
            self.assertEqual(motivo, "desativado")

            st, lista = api("GET", "/api/usuarios", token=self.tok)
            item = [u for u in lista if u["usuario"] == "tmp-rev"]
            self.assertEqual(item[0]["ativo"], 0)

            st, _ = api("POST", f"/api/usuarios/{uid}/ativo",
                        {"ativo": 1}, token=self.tok)
            self.assertEqual(st, 200)
            # Reativar devolve o login, mas não ressuscita o token antigo.
            st, _ = api("POST", "/api/login",
                        {"usuario": "tmp-rev", "senha": "segredo1"})
            self.assertEqual(st, 200)
            st, _ = api("GET", "/api/me", token=tok_rev)
            self.assertEqual(st, 403)

            # A própria conta edita nome e usuário; o login local passa a usar
            # o novo nome e a colisão com outra conta é recusada.
            st, sess = api("POST", "/api/login",
                           {"usuario": "tmp-rev", "senha": "segredo1"})
            self.assertEqual(st, 200)
            tok2 = sess["token"]
            st, conta = api("POST", "/api/me/conta",
                            {"nome": "  Rev  Teste ", "usuario": "tmp-rev-2"},
                            token=tok2)
            self.assertEqual(st, 200, conta)
            self.assertEqual(conta["nome"], "Rev Teste")
            self.assertEqual(conta["usuario"], "tmp-rev-2")
            st, eu = api("GET", "/api/me", token=tok2)
            self.assertEqual((eu["usuario"], eu["nome"]),
                             ("tmp-rev-2", "Rev Teste"))
            st, _ = api("POST", "/api/login",
                        {"usuario": "tmp-rev", "senha": "segredo1"})
            self.assertEqual(st, 401)
            st, _ = api("POST", "/api/login",
                        {"usuario": "tmp-rev-2", "senha": "segredo1"})
            self.assertEqual(st, 200)
            st, _ = api("POST", "/api/me/conta",
                        {"nome": "Rev Teste", "usuario": "admin"}, token=tok2)
            self.assertEqual(st, 409)
            st, _ = api("POST", "/api/me/conta",
                        {"nome": "Rev Teste", "usuario": "com espaço"},
                        token=tok2)
            self.assertEqual(st, 400)

            # --- primeiro acesso do usuário interno: o contrato de
            # usuario_google — criação, idempotência, nome do userinfo e
            # allowlist. É a função real do callback, sem INSERT. ---
            con = sqlite3.connect(DB)
            con.row_factory = sqlite3.Row
            criados = []
            try:
                for e in ("t-primeiro@exemplo.jus.br", "t-vazio@exemplo.jus.br",
                          "t-promo@exemplo.jus.br", "t-pend@exemplo.jus.br",
                          "t-lista@exemplo.jus.br", "t-lista-2@exemplo.jus.br",
                          "t-fora@outro.exemplo",
                          "t-dominio@permitido.exemplo"):
                    con.execute(
                        "DELETE FROM acessos WHERE usuario_id IN "
                        "(SELECT id FROM usuarios WHERE lower(email)=?)", (e,))
                    con.execute(
                        "DELETE FROM usuarios WHERE lower(email)=?", (e,))
                con.commit()

                # conta nova nasce aprovada, visitante, com o nome do userinfo
                # e sem nenhum escopo.
                linha, motivo = app.usuario_google(
                    con, "t-primeiro@exemplo.jus.br", "Nome Do Google")
                self.assertIsNone(motivo)
                criados.append(linha["id"])
                self.assertEqual(linha["aprovado"], 1)
                self.assertEqual(linha["admin"], 0)
                self.assertEqual(linha["nome"], "Nome Do Google")
                self.assertEqual(con.execute(
                    "SELECT COUNT(*) FROM acessos WHERE usuario_id=?",
                    (linha["id"],)).fetchone()[0], 0)

                # idempotência: o mesmo e-mail devolve a MESMA conta e não
                # sobrescreve o nome já salvo.
                linha2, motivo2 = app.usuario_google(
                    con, "t-primeiro@exemplo.jus.br", "Outro Nome")
                self.assertIsNone(motivo2)
                self.assertEqual(linha2["id"], linha["id"])
                self.assertEqual(linha2["nome"], "Nome Do Google")

                # sem nome no userinfo a conta nasce sem cadastro e o nome
                # entra depois, pelo mesmo caminho do callback.
                vazia, motivo_v = app.usuario_google(
                    con, "t-vazio@exemplo.jus.br", "")
                self.assertIsNone(motivo_v)
                criados.append(vazia["id"])
                self.assertEqual((vazia["nome"] or "").strip(), "")
                preenchida, _ = app.usuario_google(
                    con, "t-vazio@exemplo.jus.br", "Nome Depois")
                self.assertEqual(preenchida["nome"], "Nome Depois")

                # conta não aprovada não ganha sessão, mesmo com cadastro.
                con.execute(
                    "INSERT INTO usuarios (usuario, senha_sha256, aprovado,"
                    " admin, email, nome) VALUES ('t-pend','x',0,0,"
                    "'t-pend@exemplo.jus.br','')")
                uid_pend = con.execute(
                    "SELECT last_insert_rowid()").fetchone()[0]
                criados.append(uid_pend)
                con.commit()
                pend, motivo_pend = app.usuario_google(
                    con, "t-pend@exemplo.jus.br")
                self.assertIsNone(pend)
                self.assertEqual(motivo_pend, "pendente")

                # A allowlist do teste é sintética: não depende do
                # ADMIN_EMAILS do ambiente e não apaga a conta de ninguém
                # que já exista no banco.
                allow_antigo = app.ADMIN_EMAILS
                app.ADMIN_EMAILS = {"t-lista@exemplo.jus.br",
                                    "t-lista-2@exemplo.jus.br"}
                try:
                    # e-mail da allowlist: conta nova já nasce admin.
                    nova_adm, _ = app.usuario_google(
                        con, "t-lista@exemplo.jus.br", "Admin Da Lista")
                    self.assertIsNotNone(nova_adm)
                    assert nova_adm is not None
                    criados.append(nova_adm["id"])
                    self.assertEqual(nova_adm["admin"], 1)

                    # promoção: quem já tinha conta sem admin sobe ao chegar
                    # com o e-mail da lista (ramo de conta existente).
                    promo, _ = app.usuario_google(
                        con, "t-promo@exemplo.jus.br", "Antes Da Lista")
                    self.assertIsNotNone(promo)
                    assert promo is not None
                    criados.append(promo["id"])
                    self.assertEqual(promo["admin"], 0)
                    con.execute("UPDATE usuarios SET email=? WHERE id=?",
                                ("t-lista-2@exemplo.jus.br", promo["id"]))
                    con.commit()
                    promovida, _ = app.usuario_google(
                        con, "t-lista-2@exemplo.jus.br")
                    self.assertEqual(promovida["id"], promo["id"])
                    self.assertEqual(promovida["admin"], 1)
                finally:
                    app.ADMIN_EMAILS = allow_antigo

                # --- política institucional: vazia = aberta (demo); com
                # domínio, o servidor recusa e-mail de fora antes de criar ou
                # devolver a conta, mesmo que ela já exista. ---
                dominios_antigos = app.DOMINIOS_PERMITIDOS
                app.DOMINIOS_PERMITIDOS = set()
                try:
                    aberta, motivo_aberta = app.usuario_google(
                        con, "t-fora@outro.exemplo", "Visitante De Fora")
                    self.assertIsNone(motivo_aberta)
                    self.assertIsNotNone(aberta)
                    assert aberta is not None
                    criados.append(aberta["id"])

                    app.DOMINIOS_PERMITIDOS = {"permitido.exemplo"}
                    negada, motivo_negada = app.usuario_google(
                        con, "t-fora@outro.exemplo", "Visitante De Fora")
                    self.assertIsNone(negada)
                    self.assertEqual(motivo_negada, "dominio")
                    # a allowlist de admin não fura a política de domínio
                    app.ADMIN_EMAILS = {"t-fora@outro.exemplo"}
                    try:
                        sem_admin, motivo_admin = app.usuario_google(
                            con, "t-fora@outro.exemplo", "Admin De Fora")
                        self.assertIsNone(sem_admin)
                        self.assertEqual(motivo_admin, "dominio")
                    finally:
                        app.ADMIN_EMAILS = allow_antigo
                    # o domínio autorizado continua entrando
                    dentro, motivo_dentro = app.usuario_google(
                        con, "t-dominio@permitido.exemplo", "Dentro Do Dominio")
                    self.assertIsNone(motivo_dentro)
                    self.assertIsNotNone(dentro)
                    assert dentro is not None
                    criados.append(dentro["id"])
                finally:
                    app.DOMINIOS_PERMITIDOS = dominios_antigos
            finally:
                for uid_c in set(criados):
                    con.execute(
                        "DELETE FROM acessos WHERE usuario_id=?", (uid_c,))
                    con.execute("DELETE FROM usuarios WHERE id=?", (uid_c,))
                con.commit()
                con.close()
        finally:
            con = sqlite3.connect(DB)
            con.execute(
                "UPDATE contatos SET nome=?, cargo=?, telefone=?, email=?,"
                " fonte=?, vigente_desde=? WHERE id=?",
                (original["nome"], original["cargo"], original["telefone"],
                 original["email"], original["fonte"],
                 original["vigente_desde"], contato))
            con.execute("DELETE FROM acessos WHERE usuario_id=?", (uid,))
            con.execute("DELETE FROM usuarios WHERE id=?", (uid,))
            con.commit()
            con.close()
            notif_limpar(marco)


class TestHistoricoAutor(unittest.TestCase):
    """Auditoria sem autor não serve: o registro tem de dizer quem fez."""

    @classmethod
    def setUpClass(cls):
        st, corpo = api("POST", "/api/login",
                        {"usuario": "admin", "senha": "admin123"})
        assert st == 200, corpo
        cls.tok = corpo["token"]

    def test_autor_registrado_na_criacao(self):
        con = sqlite3.connect(DB)
        setor = con.execute("SELECT id FROM setores ORDER BY id LIMIT 1"
                            ).fetchone()[0]
        admin_id = con.execute(
            "SELECT id FROM usuarios WHERE usuario='admin'").fetchone()[0]
        forum = con.execute("SELECT id FROM foruns ORDER BY id LIMIT 1"
                            ).fetchone()[0]
        unidade = con.execute(
            "SELECT id FROM unidades WHERE virtual=0 AND forum_id IS NOT NULL"
            " ORDER BY id LIMIT 1").fetchone()[0]
        con.close()
        marco = notif_marco()
        ucid = util_id = util_hist = None
        st, corpo = api("POST", "/api/contatos",
                        {"nome": "Teste Autor", "setor_id": setor},
                        token=self.tok)
        self.assertEqual(st, 201, corpo)
        cid = corpo["id"]
        # Contato geral sem setor_id: o formulário manda o fórum e o servidor
        # resolve o setor virtual por baixo.
        st, geral = api("POST", "/api/contatos",
                        {"nome": "Teste Geral", "forum_id": forum},
                        token=self.tok)
        self.assertEqual(st, 201, geral)
        gid = geral["id"]
        # Contato preso direto à unidade: o formulário manda unidade_id e o
        # servidor resolve o setor virtual que a árvore esconde.
        st, da_unidade = api("POST", "/api/contatos",
                             {"nome": "Teste Unidade", "unidade_id": unidade},
                             token=self.tok)
        self.assertEqual(st, 201, da_unidade)
        ucid = da_unidade["id"]
        # Telefones Úteis: CRUD global, reservado ao administrador.
        st, util = api("POST", "/api/uteis",
                       {"nome": "Teste Util", "tipo": "Telefone",
                        "valor": "(27) 9000-XXXX"}, token=self.tok)
        self.assertEqual(st, 201, util)
        util_id = util_hist = util["id"]
        try:
            con = sqlite3.connect(DB)
            con.row_factory = sqlite3.Row
            linhas = con.execute(
                "SELECT acao, usuario_id, autor_nome FROM historico"
                " WHERE contato_id=?", (cid,)).fetchall()
            self.assertEqual([r["acao"] for r in linhas], ["criar"])
            self.assertEqual(linhas[0]["usuario_id"], admin_id)
            self.assertEqual(linhas[0]["autor_nome"], "admin")
            autor = con.execute(
                "SELECT u.usuario FROM historico h JOIN usuarios u"
                " ON u.id=h.usuario_id WHERE h.contato_id=?", (cid,)
            ).fetchone()
            self.assertEqual(autor[0], "admin")
            con.close()
            st, hist = api("GET", "/api/historico", token=self.tok)
            self.assertEqual(st, 200)
            item = [h for h in hist if h.get("contato_id") == cid]
            self.assertTrue(item, "a criação não apareceu no histórico")
            self.assertEqual(item[0]["autor"], "admin")
            st, arvore = api("GET", "/api/hierarquia")
            no_forum = next(f for c in arvore["comarcas"] for f in c["foruns"]
                            if f["id"] == forum)
            self.assertIn(gid, {c["id"] for c in no_forum["contatos"]},
                          "contato criado por forum_id não subiu para os gerais")
            no_unidade = next(n for c in arvore["comarcas"] for f in c["foruns"]
                              for n in f.get("nos", []) if n["id"] == unidade)
            self.assertIn(ucid, {c["id"] for c in no_unidade["contatos"]},
                          "contato criado por unidade_id não apareceu na unidade")
            st, _ = api("PUT", "/api/uteis/" + util_id,
                        {"nome": "Teste Util Editado", "tipo": "Telefone",
                         "valor": "(27) 9001-XXXX"}, token=self.tok)
            self.assertEqual(st, 200)
            st, conf = api("POST", "/api/uteis/" + util_id + "/conferir", {},
                           token=self.tok)
            self.assertEqual(st, 200)
            self.assertTrue(conf.get("conferidoEm"))
            st, arvore2 = api("GET", "/api/hierarquia")
            util2 = next(u for u in arvore2["uteis"] if u["id"] == util_id)
            self.assertEqual(util2["nome"], "Teste Util Editado")
            self.assertTrue(util2["conferidoEm"])
            st, _ = api("DELETE", "/api/uteis/" + util_id, token=self.tok)
            self.assertEqual(st, 200)
            st, _ = api("PUT", "/api/uteis/" + util_id,
                        {"nome": "Sumiu", "valor": "x"}, token=self.tok)
            self.assertEqual(st, 404, "telefone útil removido continuou editável")
            util_id = None
        finally:
            api("DELETE", "/api/contatos/" + cid, token=self.tok)
            api("DELETE", "/api/contatos/" + gid, token=self.tok)
            if ucid:
                api("DELETE", "/api/contatos/" + ucid, token=self.tok)
            if util_id:
                api("DELETE", "/api/uteis/" + util_id, token=self.tok)
            # Limpeza cirúrgica: só as linhas de auditoria deste contato de
            # teste (o histórico real é append-only e não se toca).
            con = sqlite3.connect(DB)
            con.execute("DELETE FROM historico WHERE contato_id IN (?,?,?,?)",
                        (cid, gid, ucid or "", util_hist or ""))
            con.commit()
            con.close()
            notif_limpar(marco)


if __name__ == "__main__":
    unittest.main(verbosity=2)
