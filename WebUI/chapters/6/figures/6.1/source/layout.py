"""Typeset the print edition of Fig. 6.1, keeping its caption outlines as paths."""
from base64 import b64encode
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET

from PIL.PngImagePlugin import PngInfo
from reportlab.graphics import renderPDF
from reportlab.graphics.shapes import Drawing, Group
from reportlab.graphics.svgpath import SvgPath
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas
import pypdfium2 as pdfium

W, H, PHOTO = 5680, 2328, 2016
K = 448 / W
TITLE = '图6.1_点云与曲面重建'
CREDIT = ('Infinite, 3D Head Scan by Lee Perry-Smith / Infinite-Realities. '
          'CC BY 3.0 https://creativecommons.org/licenses/by/3.0/ '
          'Adapted by cropping, sampling, surface reconstruction and rendering. '
          'Source: https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/LeePerrySmith')


def typeset(layer, directory):
    photo = ImageReader(str(layer))
    if photo.getSize() != (W, PHOTO):
        raise ValueError('Expected the full 5680 by 2016 Cycles render')
    directory.mkdir(parents=True, exist_ok=True)
    template = Path(__file__).with_name('labels.svg').read_text(encoding='utf-8')
    start, content = template.split('>', 1)
    svg = start + ' xmlns:xlink="http://www.w3.org/1999/xlink">\n'
    svg += f'<desc>{CREDIT}</desc><rect width="{W}" height="{H}" fill="white"/>\n'
    data = b64encode(layer.read_bytes()).decode('ascii')
    svg += f'<image width="{W}" height="{PHOTO}" xlink:href="data:image/png;base64,{data}"/>\n'
    (directory / (TITLE + '.svg')).write_text(svg + content, encoding='utf-8')

    file = directory / (TITLE + '.pdf')
    pdf = Canvas(str(file), pagesize=(W * K, H * K), pageCompression=1)
    pdf.setTitle('图 6.1　点云与曲面重建')
    pdf.setAuthor('')
    pdf.setCreator('dgp-figs / Blender Cycles / ReportLab')
    pdf.setSubject(CREDIT)
    pdf.scale(K, K)
    pdf.setFillColorRGB(1, 1, 1)
    pdf.rect(0, 0, W, H, stroke=0, fill=1)
    pdf.drawImage(photo, 0, H - PHOTO, W, PHOTO, mask='auto')
    outlines = Drawing(W, H)
    outlines.translate(0, H)
    outlines.scale(1, -1)
    for item in ET.fromstring(template).findall('{http://www.w3.org/2000/svg}path'):
        op, args = re.fullmatch(r'(translate|scale)\(([^)]+)\)', item.attrib['transform']).groups()
        group = Group()
        getattr(group, op)(*map(float, args.split()))
        group.add(SvgPath(item.attrib['d'], fillColor=HexColor(item.attrib['fill']),
                          fillMode=1, strokeColor=None))
        outlines.add(group)
    renderPDF.draw(outlines, pdf, 0, 0)
    pdf.showPage()
    pdf.save()

    with pdfium.PdfDocument(str(file)) as doc:
        page = doc[0]
        bitmap = page.render(scale=1 / K - 1e-7)
        print_image = bitmap.to_pil()
        if print_image.size != (W, H):
            raise ValueError(f'Unexpected page dimensions: {print_image.size}')
        metadata = PngInfo()
        metadata.add_text('Description', CREDIT)
        print_image.save(directory / (TITLE + '.png'), dpi=(900, 900), pnginfo=metadata)


if __name__ == '__main__':
    typeset(Path(sys.argv[1]), Path(sys.argv[2]))
