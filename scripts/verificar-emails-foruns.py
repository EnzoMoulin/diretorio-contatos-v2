#!/usr/bin/env python3
"""Confere os e-mails de cabeçalho dos 72 fóruns no seed contra o catálogo.

O reconciliador da v3 confronta os contatos (CONTATOS.csv → UNIDADES → FORUM_ID);
o campo EMAIL do fórum não passava por nenhuma conferência automática. Esta
verificação fecha essa lacuna: parte do catálogo de comarcas de junho/2026
(fixture versionada em docs/catalogo-emails-foruns.json, com o domínio real
mascarado) e exige que seed_mascarado.json reproduza exatamente os cabeçalhos.

Sem e-mail no catálogo (e, portanto, `email` vazio no seed):
FOR0004 (Prainha), FOR0005 (Serra) e FOR0032 (Cachoeiro de Itapemirim).
FOR0001 (Fórum Cível) vale `editais-civel-vitoria@exemplo.jus.br`.

Uso: python3 scripts/verificar-emails-foruns.py [--seed caminho]
"""
import argparse
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SEED_PADRAO = RAIZ / "seed_mascarado.json"
CATALOGO_PADRAO = RAIZ / "docs" / "catalogo-emails-foruns.json"


def carregar(caminho: Path):
    with open(caminho, encoding="utf-8") as arquivo:
        return json.load(arquivo)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=Path, default=SEED_PADRAO)
    parser.add_argument("--catalogo", type=Path, default=CATALOGO_PADRAO)
    args = parser.parse_args()

    seed = carregar(args.seed)
    catalogo = carregar(args.catalogo)
    esperado = catalogo.get("emails")
    if not isinstance(esperado, dict) or len(esperado) != 72:
        print("catálogo versionado inválido: esperados 72 fóruns", file=sys.stderr)
        return 1

    foruns = seed.get("foruns")
    if not isinstance(foruns, list):
        print("seed inválido: falta a lista `foruns`", file=sys.stderr)
        return 1

    encontrado = {}
    for forum in foruns:
        fid = forum.get("id")
        if not fid or fid in encontrado:
            print(f"seed inválido: id de fórum vazio ou repetido ({fid!r})", file=sys.stderr)
            return 1
        encontrado[fid] = (forum.get("email") or "").strip().lower()

    erros = []
    faltando = sorted(set(esperado) - set(encontrado))
    sobrando = sorted(set(encontrado) - set(esperado))
    if faltando:
        erros.append(f"fóruns ausentes no seed: {', '.join(faltando)}")
    if sobrando:
        erros.append(f"fóruns fora do catálogo versionado: {', '.join(sobrando)}")
    for fid in sorted(set(esperado) & set(encontrado)):
        if encontrado[fid] != esperado[fid]:
            erros.append(
                f"{fid}: seed={encontrado[fid]!r}, catálogo={esperado[fid]!r}")

    if erros:
        print("E-mails de fóruns divergem do catálogo:", file=sys.stderr)
        for erro in erros:
            print(f"  - {erro}", file=sys.stderr)
        return 1

    vazios = sorted(fid for fid, email in esperado.items() if not email)
    print(f"e-mails de fóruns: 72 conferidos ({72 - len(vazios)} preenchidos; "
          f"{len(vazios)} vazios no catálogo: {', '.join(vazios)}) — OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
