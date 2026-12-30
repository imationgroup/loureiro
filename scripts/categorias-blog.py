#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Rehace los listados del blog a partir de las categorías de cada post.

    python scripts/categorias-blog.py

Un post puede estar en varias categorías. Se dicen en el propio artículo, en
el bloque «art__meta», con un enlace por categoría:

    <div class="art__meta">
      <a class="cat" href="/blog/electricidad/">Electricidad</a>
      <a class="cat" href="/blog/instalaciones/">Instalaciones</a>
    </div>

La primera es la principal, la de la carpeta donde vive el post. Las demás
solo lo añaden a otros listados: la dirección del post no cambia, así que
Google no ve contenido repetido.

La tarjeta de cada post se escribe una vez, en la portada (blog/index.html).
De ahí salen, en el mismo orden, las de cada categoría y subcategoría.
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
BLOG = RAIZ / "blog"

TARJETA = re.compile(r'[ \t]*<a class="post" href="([^"]+)">.*?</a>\n', re.S)
ETIQUETA = re.compile(r'(<span class="post__cat">).*?(</span>)', re.S)
LISTADO = re.compile(r'([ \t]*<div class="posts">\n)(.*?)(\n?[ \t]*</div>\s*<div class="artcta">)', re.S)
META = re.compile(r'<div class="art__meta">(.*?)</div>', re.S)
CAT = re.compile(r'<a class="cat" href="([^"]+)">(.*?)</a>', re.S)


def leer(ruta: Path) -> str:
    return ruta.read_text(encoding="utf-8")


def guardar(ruta: Path, texto: str) -> bool:
    if leer(ruta) == texto:
        return False
    ruta.write_text(texto, encoding="utf-8", newline="\n")
    print("  actualizado", ruta.relative_to(RAIZ).as_posix())
    return True


def categorias_de(url: str) -> list[tuple[str, str]]:
    """[(dirección, nombre)] de las categorías que declara el post."""
    ruta = RAIZ / url.lstrip("/")
    if not ruta.exists():
        sys.exit(f"La portada enlaza un post que no existe: {url}")
    bloque = META.search(leer(ruta))
    cats = CAT.findall(bloque.group(1)) if bloque else []
    if not cats:
        sys.exit(f"El post no dice su categoría: {url}")
    for direccion, _ in cats:
        if not (RAIZ / direccion.strip("/") / "index.html").exists():
            sys.exit(f"{url} dice una categoría que no existe: {direccion}")
    return cats


def main():
    portada = BLOG / "index.html"
    texto = leer(portada)
    tarjetas = []      # (dirección del post, categorías, tarjeta)

    def etiquetar(m):
        cats = categorias_de(m.group(1))
        nombres = " · ".join(nombre for _, nombre in cats)
        tarjeta = ETIQUETA.sub(lambda e: e.group(1) + nombres + e.group(2), m.group(0))
        tarjetas.append((m.group(1), [d for d, _ in cats], tarjeta))
        return tarjeta

    guardar(portada, TARJETA.sub(etiquetar, texto))

    for indice in sorted(BLOG.glob("*/index.html")) + sorted(BLOG.glob("*/*/index.html")):
        propia = "/" + indice.parent.relative_to(RAIZ).as_posix() + "/"
        # Una categoría lista también lo que hay en sus subcategorías.
        suyas = [t for url, cats, t in tarjetas
                 if url.startswith(propia) or any(c.startswith(propia) for c in cats)]
        print(f"{propia}: {len(suyas)}")
        if not suyas:
            continue
        pagina = leer(indice)
        if not LISTADO.search(pagina):
            sys.exit(f"{propia} no tiene listado de posts")
        guardar(indice, LISTADO.sub(
            lambda m: m.group(1) + "\n" + "\n".join(suyas) + "\n    </div>\n\n    <div class=\"artcta\">",
            pagina, count=1))

    en_portada = {url for url, _, _ in tarjetas}
    for ruta in sorted(BLOG.rglob("*.html")):
        url = "/" + ruta.relative_to(RAIZ).as_posix()
        if ruta.name != "index.html" and url not in en_portada and "Contenido movido" not in leer(ruta):
            print("⚠ Sin tarjeta en la portada:", url)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    main()
