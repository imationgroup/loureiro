#!/usr/bin/env python3
"""Crea una subcategoría del blog dentro de una categoría que ya existe.

    python scripts/nueva-subcategoria.py albanileria tratamiento-de-humedades \
        "Tratamiento de humedades" "Condensación, moho y filtraciones: de dónde vienen y cómo se arreglan."

    python scripts/nueva-subcategoria.py --menus     # solo rehace los menús

Crea /blog/<categoria>/<subcategoria>/ a partir de la página de la categoría y
rehace el menú de subcategorías en la categoría y en todas sus hermanas. Los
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


def rehacer_menus(categoria: Path):
    """El mismo menú en la categoría y en cada subcategoría, con la suya marcada."""
    hijas = subcategorias(categoria)
    base = f"/blog/{categoria.name}/"
    for pagina in [categoria, *hijas]:
        enlaces = [(base, f"Todo en {nombre_de(categoria)}", pagina == categoria)]
        enlaces += [(f"{base}{h.name}/", nombre_de(h), pagina == h) for h in hijas]
        menu = "" if not hijas else (
            "      <!-- subcategorías -->\n"
            f'      <nav class="cats cats--sub" aria-label="Subcategorías de {html.escape(nombre_de(categoria))}">\n'
            + "".join(f'      <a href="{u}"{" class=" + chr(34) + "is-on" + chr(34) if puesta else ""}>'
                      f"<span>{html.escape(t)}</span></a>\n" for u, t, puesta in enlaces)
            + "      </nav>\n      <!-- /subcategorías -->\n")
        texto = MENU.sub("", leer(pagina / "index.html"))
        fin = texto.index("</nav>", texto.index('<nav class="cats"')) + len("</nav>\n")
        escribir(pagina / "index.html", texto[:fin] + menu + texto[fin:])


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
        for categoria in (d for d in BLOG.iterdir() if (d / "index.html").exists()):
            rehacer_menus(categoria)
        return
    if len(args) != 4:
        sys.exit(__doc__)
    categoria = BLOG / args[0]
    if not (categoria / "index.html").exists():
        sys.exit(f"No existe la categoría blog/{args[0]}/")
    crear(categoria, *args[1:])
    rehacer_menus(categoria)
    print(f"Creada: /blog/{args[0]}/{args[1]}/")


if __name__ == "__main__":
    main()
