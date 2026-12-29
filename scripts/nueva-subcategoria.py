#!/usr/bin/env python3
"""Crea una subcategoría del blog dentro de una categoría que ya existe.

    python scripts/nueva-subcategoria.py albanileria tratamiento-de-humedades \
        "Tratamiento de humedades" "Condensación, moho y filtraciones: de dónde vienen y cómo se arreglan."

    python scripts/nueva-subcategoria.py --menus     # solo rehace el apartado

Crea /blog/<categoria>/<subcategoria>/ a partir de la página de la categoría y
rehace el apartado «Subcategorías» en la portada del blog, la categoría y sus
hermanas. Los
posts van dentro de esa carpeta, y su tarjeta se pone en tres sitios: la
subcategoría, su categoría y la portada del blog.

El sitemap, el feed y las visitas del panel las reconocen solas por la carpeta.
Solo librería estándar.
"""

import html
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
BLOG = RAIZ / "blog"
WEB = "https://loureirosoluciones.es"
CARPETA = ('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10'
           'a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/></svg>')
MENU = re.compile(r"[ \t]*<!-- subcategorías -->.*?<!-- /subcategorías -->\n", re.S)


def leer(ruta: Path) -> str:
    return ruta.read_text(encoding="utf-8")


def escribir(ruta: Path, texto: str):
    ruta.write_text(texto, encoding="utf-8", newline="\n")


def nombre_de(carpeta: Path) -> str:
    """El nombre visible es el <h1> de su página."""
    return html.unescape(re.search(r"<h1>(.*?)</h1>", leer(carpeta / "index.html"), re.S).group(1)).strip()


def subcategorias(categoria: Path) -> list[Path]:
    return sorted((d for d in categoria.iterdir() if (d / "index.html").exists()), key=nombre_de)


def cambiar(texto: str, patron: str, nuevo: str) -> str:
    texto, n = re.subn(patron, lambda _: nuevo, texto, count=1, flags=re.S)
    if n != 1:
        sys.exit(f"La página de la categoría no tiene lo que se esperaba: {patron}")
    return texto


def descripcion_de(carpeta: Path) -> str:
    """La frase que va debajo del <h1>."""
    return html.unescape(re.search(r"</h1>\s*<p>(.*?)</p>", leer(carpeta / "index.html"), re.S).group(1)).strip()


def poner_apartado(pagina: Path, titulo: str, hijas: list[Path], volver: str = "", lista: str = ""):
    """El apartado de subcategorías, debajo de los botones de categorías."""
    fichas = ""
    for h in hijas:
        aqui = h == pagina.parent
        # En la portada del blog, cada una dice de qué categoría es.
        de = f"<small>{html.escape(nombre_de(h.parent))}</small>" if pagina.parent == BLOG else ""
        fichas += (
            f'        <a class="subcat{" is-on" if aqui else ""}" href="/blog/{h.parent.name}/{h.name}/"'
            f'{" aria-current=" + chr(34) + "page" + chr(34) if aqui else ""}>\n'
            f"          {CARPETA}\n"
            f"          <span>{de}<b>{html.escape(nombre_de(h))}</b>"
            f"<em>{'Estás aquí' if aqui else html.escape(descripcion_de(h))}</em></span>\n        </a>\n")
    bloque = "" if not hijas else (
        "    <!-- subcategorías -->\n"
        '    <nav class="subcats" aria-labelledby="subcats-t">\n'
        f'      <div class="subcats__cab"><h2 id="subcats-t">{html.escape(titulo)}</h2>{volver}</div>\n'
        f'      <div class="subcats__fichas">\n{fichas}      </div>\n    </nav>\n'
        + (f'    <h2 class="subcats__lista">{html.escape(lista)}</h2>\n' if lista else "")
        + "    <!-- /subcategorías -->\n")
    texto = MENU.sub("", leer(pagina))
    fin = texto.index("</nav>", texto.index('<nav class="cats"')) + len("</nav>\n")
    escribir(pagina, texto[:fin] + bloque + texto[fin:])


def rehacer_menus():
    """En la portada del blog, en cada categoría y en cada subcategoría."""
    categorias = sorted((d for d in BLOG.iterdir() if (d / "index.html").exists()), key=nombre_de)
    todas = []
    for c in categorias:
        hijas, nombre = subcategorias(c), nombre_de(c)
        todas += hijas
        poner_apartado(c / "index.html", f"Subcategorías de {nombre}", hijas,
                       lista=f"Todos los artículos de {nombre}")
        for h in hijas:
            poner_apartado(h / "index.html", f"Subcategorías de {nombre}", hijas,
                           volver=f'<a href="/blog/{c.name}/">← Ver todo {html.escape(nombre)}</a>',
                           lista=f"Artículos de {nombre_de(h)}")
    poner_apartado(BLOG / "index.html", "Subcategorías", todas)


def crear(categoria: Path, slug: str, nombre: str, descripcion: str):
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        sys.exit("El nombre de la carpeta va en minúsculas, sin tildes y con guiones.")
    destino = categoria / slug
    if destino.exists():
        sys.exit(f"Ya existe {destino.relative_to(RAIZ)}")
    madre, url = nombre_de(categoria), f"{WEB}/blog/{categoria.name}/{slug}/"
    n, d, titulo = html.escape(nombre), html.escape(descripcion), html.escape(f"{nombre} · Blog de Loureiro Soluciones")
    t = MENU.sub("", leer(categoria / "index.html"))
    t = cambiar(t, r"<title>.*?</title>", f"<title>{titulo}</title>")
    for clave, valor in (('name="description"', d), ('property="og:title"', titulo),
                         ('property="og:description"', d), ('property="og:url"', url)):
        t = cambiar(t, rf'<meta {clave} content="[^"]*">', f'<meta {clave} content="{valor}">')
    t = cambiar(t, r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{url}">')
    pagina = {"@context": "https://schema.org", "@type": "CollectionPage", "name": f"{nombre} · Blog de Loureiro Soluciones",
              "description": descripcion, "url": url, "inLanguage": "es-ES",
              "isPartOf": {"@type": "Blog", "name": "Blog de Loureiro Soluciones", "url": f"{WEB}/blog/"}}
    migas = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i, "name": x, "item": u} for i, (x, u) in enumerate(
            [("Inicio", f"{WEB}/"), ("Blog", f"{WEB}/blog/"), (madre, f"{WEB}/blog/{categoria.name}/"), (nombre, url)], 1)]}
    ld = "".join('<script type="application/ld+json">\n' + json.dumps(x, ensure_ascii=False, indent=2) + "\n</script>\n"
                 for x in (pagina, migas))
    t = cambiar(t, r'<script type="application/ld\+json">.*</script>\n(?=</head>)', ld)
    t = cambiar(t, r'(?<=<a href="/blog/">Blog</a><span>/</span>)[^<]*?\n',
                f'<a href="/blog/{categoria.name}/">{html.escape(madre)}</a><span>/</span>{n}\n')
    t = cambiar(t, r'<p class="eyebrow">.*?</p>', f'<p class="eyebrow">{html.escape(madre)}</p>')
    t = cambiar(t, r"<h1>.*?</h1>\s*<p>.*?</p>", f"<h1>{n}</h1>\n    <p>{d}</p>")
    t = cambiar(t, r'[ \t]*<div class="posts">.*?(?=[ \t]*<div class="artcta">)', '    <div class="posts">\n    </div>\n\n')
    destino.mkdir()
    escribir(destino / "index.html", t)


def main():
    args = sys.argv[1:]
    if args == ["--menus"]:
        rehacer_menus()
        return
    if len(args) != 4:
        sys.exit(__doc__)
    categoria = BLOG / args[0]
    if not (categoria / "index.html").exists():
        sys.exit(f"No existe la categoría blog/{args[0]}/")
    crear(categoria, *args[1:])
    rehacer_menus()
    print(f"Creada: /blog/{args[0]}/{args[1]}/")


if __name__ == "__main__":
    main()
