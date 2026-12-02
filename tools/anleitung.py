"""Erzeugt anleitung.html aus docs/spieler-anleitung.md (eine Quelle, zwei Formate).
Aufruf im Repo-Ordner: python3 tools/anleitung.py"""
import markdown

with open('docs/spieler-anleitung.md', encoding='utf-8') as f:
    md = f.read()
body = markdown.markdown(md, extensions=['tables'])
html = f"""<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#1F4A36">
  <title>Siedler180 · Anleitung</title>
  <link rel="stylesheet" href="styles.css?v=33">
</head>
<body>
  <main id="app" class="rechtliches anleitung">
    <a class="zurueck-link" href="./">Zurück zur App</a>
    <!-- Erzeugt aus docs/spieler-anleitung.md mit tools/anleitung.py. Nicht von Hand ändern. -->
{body}
    <p class="hinweis rechtliches-link"><a href="datenschutz.html#impressum">Impressum</a> · <a href="datenschutz.html#datenschutz">Datenschutz</a></p>
  </main>
</body>
</html>
"""
with open('anleitung.html', 'w', encoding='utf-8') as f:
    f.write(html)
print('anleitung.html geschrieben')
