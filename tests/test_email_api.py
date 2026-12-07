#!/usr/bin/env python3
"""Envio de e-mail por API HTTP (Brevo e Resend) travado em teste.

O Render free bloqueia as portas SMTP, então o aviso de aprovação sai por API
HTTP. Estes casos não tocam a rede: `urlopen` é trocado por um dublê, e o que se
confere é a URL, o cabeçalho de autenticação e o corpo que cada provedor exige.

Duas recusas também importam: sem chave e com falha de rede, o envio retorna
False e nunca derruba a aprovação que o chamou. Não pede servidor nem banco.
"""
import json
import os
import unittest
from unittest import mock

import app

CHAVES = ("EMAIL_API_KEY", "EMAIL_FROM", "EMAIL_PROVEDOR")


class _Resposta:
    """Dublê mínimo de `urlopen`: contexto com status 2xx."""

    status = 201

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return b'{"ok": true}'


class TestEnvioPorApi(unittest.TestCase):
    def setUp(self):
        self._antes = {k: os.environ.pop(k, None) for k in CHAVES}

    def tearDown(self):
        for k, v in self._antes.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_sem_chave_nao_tenta_enviar(self):
        with mock.patch("urllib.request.urlopen") as abrir:
            self.assertFalse(app._send_email("destino@exemplo.jus.br", "Assunto", "Corpo"))
        abrir.assert_not_called()

    def test_brevo_usa_api_key_e_payload_textual(self):
        os.environ.update({
            "EMAIL_API_KEY": "chave-falsa",
            "EMAIL_FROM": "remetente@exemplo.jus.br",
        })
        with mock.patch("urllib.request.urlopen", return_value=_Resposta()) as abrir:
            ok = app._send_email(["a@exemplo.jus.br", "b@exemplo.jus.br"], "Assunto", "Corpo")
        self.assertTrue(ok)
        req = abrir.call_args.args[0]
        self.assertEqual(req.full_url, "https://api.brevo.com/v3/smtp/email")
        self.assertEqual(req.headers.get("Api-key"), "chave-falsa")
        corpo = json.loads(req.data.decode("utf-8"))
        self.assertEqual(corpo["sender"]["email"], "remetente@exemplo.jus.br")
        self.assertEqual([d["email"] for d in corpo["to"]],
                         ["a@exemplo.jus.br", "b@exemplo.jus.br"])
        self.assertEqual(corpo["subject"], "Assunto")
        self.assertEqual(corpo["textContent"], "Corpo")

    def test_resend_usa_bearer_e_payload_from(self):
        os.environ.update({
            "EMAIL_API_KEY": "chave-falsa",
            "EMAIL_FROM": "remetente@exemplo.jus.br",
            "EMAIL_PROVEDOR": "resend",
        })
        with mock.patch("urllib.request.urlopen", return_value=_Resposta()) as abrir:
            ok = app._send_email("a@exemplo.jus.br", "Assunto", "Corpo")
        self.assertTrue(ok)
        req = abrir.call_args.args[0]
        self.assertEqual(req.full_url, "https://api.resend.com/emails")
        self.assertEqual(req.headers.get("Authorization"), "Bearer chave-falsa")
        corpo = json.loads(req.data.decode("utf-8"))
        self.assertEqual(corpo["from"], "remetente@exemplo.jus.br")
        self.assertEqual(corpo["to"], ["a@exemplo.jus.br"])
        self.assertEqual(corpo["text"], "Corpo")

    def test_provedor_desconhecido_nao_envia(self):
        os.environ.update({
            "EMAIL_API_KEY": "chave-falsa",
            "EMAIL_FROM": "remetente@exemplo.jus.br",
            "EMAIL_PROVEDOR": "smtp",
        })
        with mock.patch("urllib.request.urlopen") as abrir:
            self.assertFalse(app._send_email("a@exemplo.jus.br", "Assunto", "Corpo"))
        abrir.assert_not_called()

    def test_falha_de_rede_nao_derruba_o_fluxo(self):
        os.environ.update({
            "EMAIL_API_KEY": "chave-falsa",
            "EMAIL_FROM": "remetente@exemplo.jus.br",
        })
        with mock.patch("urllib.request.urlopen", side_effect=OSError("sem rede")):
            self.assertFalse(app._send_email("a@exemplo.jus.br", "Assunto", "Corpo"))


if __name__ == "__main__":
    unittest.main()
