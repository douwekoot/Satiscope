# Makes the installer's fonts: Latin only, one weight per file, under our own names so that Setup never picks another
# Roboto on the PC. Needs fontTools and brotli (pip install fonttools brotli).
#   python build/installer/fonts.py
# The sources are the npm packages @fontsource/roboto and @fontsource-variable/roboto-flex (SIL OFL 1.1).
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
ROBOTO = ROOT / 'node_modules/@fontsource/roboto/files'
FLEX = ROOT / 'node_modules/@fontsource-variable/roboto-flex/files'
OUT = ROOT / 'build/installer/fonts'
# Latin plus curly quotes, the ellipsis, the en dash and the minus sign.
CHARS = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x2013, 0x2212]


def make(source, target, family, axes=None):
    font = TTFont(source, recalcTimestamp=False)
    font.flavor = None
    if axes:
        every = {axis.axisTag: axis.defaultValue for axis in font['fvar'].axes}
        font = instantiateVariableFont(font, {**every, **axes})
    options = subset.Options()
    options.name_IDs = ['*']
    options.layout_features = ['kern', 'liga']
    options.notdef_outline = True
    options.hinting = True
    cut = subset.Subsetter(options)
    cut.populate(unicodes=CHARS)
    cut.subset(font)
    names = {1: family, 2: 'Regular', 3: family, 4: family, 6: family.replace(' ', '')}
    for name_id in (1, 2, 3, 4, 6, 16, 17, 21, 22, 25):
        font['name'].removeNames(nameID=name_id)
        if name_id in names:
            font['name'].setName(names[name_id], name_id, 3, 1, 0x409)
    # Windows asks for the plain style of each family, whatever the real weight is.
    font['OS/2'].usWeightClass = 400
    font['OS/2'].fsSelection = (font['OS/2'].fsSelection & ~0x21) | 0x40
    font['head'].macStyle = 0
    font.save(OUT / target)


make(ROBOTO / 'roboto-latin-400-normal.woff2', 'text.ttf', 'Satiscope Text')
make(ROBOTO / 'roboto-latin-500-normal.woff2', 'medium.ttf', 'Satiscope Medium')
make(FLEX / 'roboto-flex-latin-full-normal.woff2', 'title.ttf', 'Satiscope Title', {'wght': 700, 'wdth': 118})
