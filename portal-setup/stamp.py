"""Run this before putting a portal change live:  python3 portal-setup/stamp.py
Browsers keep files for ten minutes. This puts a new number on the portal's scripts and styles whenever they change, so nobody
gets the new page with the old scripts."""
import hashlib, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
page = root / 'portal.html'
text = page.read_text()
for name in ['styles.css', 'papers.js', 'portal.js']:
    number = hashlib.md5((root / name).read_bytes()).hexdigest()[:8]
    text, n = re.subn(r'"/%s(\?v=\w+)?"' % re.escape(name), '"/%s?v=%s"' % (name, number), text)
    assert n == 1, name
page.write_text(text)
print('Done')
