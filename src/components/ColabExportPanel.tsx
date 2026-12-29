import React, { useState } from 'react';
import { ProjectState, ColabSpeedPreset } from '../types';
import { Copy, Check, ExternalLink, Sparkles, Download, Zap, Gauge, ShieldCheck } from 'lucide-react';

interface Props {
  project: ProjectState;
  onBack: () => void;
}

const SPEED_OPTIONS: Array<{
  id: ColabSpeedPreset;
  label: string;
  badge: string;
  desc: string;
  crf: number;
  nvencPreset: string;
}> = [
  {
    id: 'medium',
    label: 'Medium',
    badge: 'Menor arquivo',
    desc: 'Compressão mais eficiente (arquivo final mais leve), porém demora mais na CPU.',
    crf: 18,
    nvencPreset: 'p4',
  },
  {
    id: 'fast',
    label: 'Fast',
    badge: 'Recomendado',
    desc: 'Ótimo equilíbrio entre rapidez e tamanho do MP4, mantendo a qualidade visual.',
    crf: 18,
    nvencPreset: 'p2',
  },
  {
    id: 'ultrafast',
    label: 'Ultra Fast',
    badge: 'Máxima velocidade',
    desc: 'Exportação bem mais rápida na CPU mantendo a qualidade visual (gera arquivo um pouco maior em MB).',
    crf: 18,
    nvencPreset: 'p1',
  },
];

export default function ColabExportPanel({ project, onBack }: Props) {
  const [copied, setCopied] = useState(false);
  const [speedPreset, setSpeedPreset] = useState<ColabSpeedPreset>('fast');

  const selectedSpeed = SPEED_OPTIONS.find((s) => s.id === speedPreset) || SPEED_OPTIONS[1];
  const imageEditsCount = project.edits.filter((e) => e.type === 'image').length;

  const adj = {
    brightness: project.adjustments.brightness ?? 100,
    contrast: project.adjustments.contrast ?? 100,
    saturation: project.adjustments.saturation ?? 100,
    sharpness: project.adjustments.sharpness ?? 100,
  };

  const generateColabScript = () => {
    const sortedEdits = [...(project.edits || [])]
      .sort((a, b) => (a.startTime || 0) - (b.startTime || 0))
      .map(({ imageUrl: _unusedBlob, ...rest }) => rest);
    const editsJson = JSON.stringify(sortedEdits, null, 2);
    const safeEditsJson = editsJson.replace(/\\/g, '\\\\').replace(/'''/g, "\\'\\'\\'");
    const adjustmentsJson = JSON.stringify(adj);

    return `# ==============================================================================
# 🚀 THUMBNAIL BOOSTER - PIPELINE COLAB OTIMIZADO (PASSAGEM ÚNICA + ÁUDIO + GPU)
# Preset selecionado: ${selectedSpeed.label.toUpperCase()} (${selectedSpeed.id})
# Ordem de upload: 1º Imagens (se houver) → 2º Vídeo (depois tudo é automático!)
# ==============================================================================

import os
import json
import math
import subprocess
from google.colab import files

EDITS_DATA = json.loads('''${safeEditsJson}''')
ADJUSTMENTS = json.loads('''${adjustmentsJson}''')
SPEED_PRESET = "${selectedSpeed.id}"
CRF_VALUE = "${selectedSpeed.crf}"
NVENC_PRESET = "${selectedSpeed.nvencPreset}"

input_file = "input_video.mp4"
final_file = "video_exportado_final.mp4"

# ------------------------------------------------------------------------------
# [1/5] Upload das IMAGENS primeiro (rápido) — evita esperar o vídeo subir!
# ------------------------------------------------------------------------------
image_edits = [e for e in EDITS_DATA if e.get('type') == 'image']
uploaded_image_names = []

if image_edits:
    print(f"🖼️ [1/5] Detectada(s) {len(image_edits)} imagem(ns) na edição:")
    for i, img_e in enumerate(image_edits, start=1):
        desc = img_e.get('imageFileName') or img_e.get('description') or f'Imagem {i}'
        print(f"   {i}. {desc} ({img_e.get('startTime', 0):.1f}s - {img_e.get('endTime', 0):.1f}s)")
    print("📤 Envie TODAS as imagens acima PRIMEIRO (você pode selecioná-las juntas):")
    uploaded_imgs = files.upload()
    uploaded_image_names = list(uploaded_imgs.keys())
    for name in uploaded_image_names:
        print(f"   ✅ Imagem recebida: {name}")
else:
    print("ℹ️ [1/5] Nenhuma imagem sobreposta na timeline — pulando upload de imagens.")

# ------------------------------------------------------------------------------
# [2/5] Upload do VÍDEO original (depois disso você pode sair da frente do PC!)
# ------------------------------------------------------------------------------
if not os.path.exists(input_file):
    print("📤 [2/5] Agora faça o upload do seu VÍDEO original:")
    print("   💡 Dica: Assim que o envio começar, todo o restante será 100% automático!")
    uploaded_vid = files.upload()
    for filename in uploaded_vid.keys():
        os.rename(filename, input_file)
        break
else:
    print(f"✅ [2/5] Vídeo já encontrado no ambiente ({input_file}).")

# ------------------------------------------------------------------------------
# [3/5] Instalação automática das dependências (sem precisar de interação)
# ------------------------------------------------------------------------------
print("⚡ [3/5] Preparando dependências (OpenCV, Pillow, Numpy, Pilmoji, FFmpeg)...")
get_ipython().system('pip install -q opencv-python numpy Pillow pilmoji')
get_ipython().system('apt-get install -y -qq ffmpeg fonts-noto-color-emoji')

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

try:
    from pilmoji import Pilmoji
    HAS_PILMOJI = True
except Exception:
    HAS_PILMOJI = False

def hex_to_rgb(hex_color, default=(255, 255, 255)):
    h = (hex_color or '').strip('#')
    if len(h) == 6:
        try:
            return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
        except ValueError:
            return default
    return default

def find_font_path(family_name):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return None

def has_nvenc():
    try:
        res = subprocess.run(
            ['ffmpeg', '-hide_banner', '-loglevel', 'error',
             '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.04',
             '-c:v', 'h264_nvenc', '-f', 'null', '-'],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15
        )
        return res.returncode == 0
    except Exception:
        return False

def probe_audio_codec(path):
    try:
        res = subprocess.run(
            ['ffprobe', '-v', 'error', '-select_streams', 'a:0',
             '-show_entries', 'stream=codec_name',
             '-of', 'default=noprint_wrappers=1:nokey=1', path],
            capture_output=True, text=True, timeout=15
        )
        codec = res.stdout.strip().lower()
        return codec if codec else None
    except Exception:
        return None

# ------------------------------------------------------------------------------
# Pré-cálculo dos ajustes de cor (LUT ultra-rápida + Nitidez)
# ------------------------------------------------------------------------------
b_factor = ADJUSTMENTS.get('brightness', 100) / 100.0
c_factor = ADJUSTMENTS.get('contrast', 100) / 100.0
s_factor = ADJUSTMENTS.get('saturation', 100) / 100.0
sharpness_val = ADJUSTMENTS.get('sharpness', 100)

USE_BC_LUT = (b_factor != 1.0) or (c_factor != 1.0)
if USE_BC_LUT:
    idx = np.arange(256, dtype=np.float32)
    bc_lut = np.clip((idx * b_factor - 128.0) * c_factor + 128.0, 0, 255).astype(np.uint8)

USE_SAT_LUT = (s_factor != 1.0)
if USE_SAT_LUT:
    idx = np.arange(256, dtype=np.float32)
    sat_lut = np.clip(idx * s_factor, 0, 255).astype(np.uint8)

USE_SHARPEN = sharpness_val > 100
USE_SOFTEN = sharpness_val < 100
if USE_SHARPEN:
    amount = ((sharpness_val - 100.0) / 100.0) * 0.8
    sharpen_kernel = np.array([
        [0.0, -amount, 0.0],
        [-amount, 1.0 + 4.0 * amount, -amount],
        [0.0, -amount, 0.0]
    ], dtype=np.float32)
elif USE_SOFTEN:
    soften_sigma = ((100.0 - sharpness_val) / 100.0) * 2.5

NEED_ADJUSTMENTS = USE_BC_LUT or USE_SAT_LUT or USE_SHARPEN or USE_SOFTEN

def apply_adjustments(frame):
    if USE_BC_LUT:
        frame = cv2.LUT(frame, bc_lut)
    if USE_SAT_LUT:
        hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
        hsv[:, :, 1] = cv2.LUT(hsv[:, :, 1], sat_lut)
        frame = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
    if USE_SHARPEN:
        frame = cv2.filter2D(frame, -1, sharpen_kernel)
    elif USE_SOFTEN:
        frame = cv2.GaussianBlur(frame, (0, 0), soften_sigma)
    return frame

# ------------------------------------------------------------------------------
# Pré-renderização e CACHE de todos os textos (com emojis e contorno) e imagens
# (Renderiza apenas 1x por elemento em vez de re-desenhar a cada frame!)
# ------------------------------------------------------------------------------
font_cache = {}
def get_font(family, size):
    key = (family, size)
    if key not in font_cache:
        fp = find_font_path(family)
        try:
            font_cache[key] = ImageFont.truetype(fp, size) if fp else ImageFont.load_default()
        except Exception:
            font_cache[key] = ImageFont.load_default()
    return font_cache[key]

def rgba_pil_to_overlay(pil_rgba, x, y, start_t, end_t):
    arr = np.array(pil_rgba, dtype=np.uint8)
    # Remove bordas totalmente transparentes mantendo o alinhamento exato
    alpha_mask = arr[:, :, 3] > 0
    if not np.any(alpha_mask):
        return None
    ys, xs = np.where(alpha_mask)
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    cropped = arr[y0:y1, x0:x1]
    bgr = cv2.cvtColor(cropped[:, :, :3], cv2.COLOR_RGB2BGR)
    alpha = (cropped[:, :, 3:4].astype(np.float32)) / 255.0
    return {
        'start': float(start_t),
        'end': float(end_t),
        'x': int(x) + x0,
        'y': int(y) + y0,
        'bgr': bgr,
        'alpha': alpha,
        'h': bgr.shape[0],
        'w': bgr.shape[1],
    }

def build_text_overlay(edit):
    text = edit.get('content', '')
    if not text:
        return None
    style = edit.get('style', {})
    font_size = max(8, int(style.get('fontSize', 48)))
    font = get_font(style.get('fontFamily', 'Impact'), font_size)
    text_color = hex_to_rgb(style.get('color', '#ffffff'), (255, 255, 255))
    border_color = hex_to_rgb(style.get('borderColor', '#000000'), (0, 0, 0))
    border_width = max(0, int(style.get('borderWidth', 2)))

    # Calcula espaço seguro para texto + contorno + emojis
    tmp = Image.new("RGBA", (1, 1))
    tmp_draw = ImageDraw.Draw(tmp)
    try:
        bbox = tmp_draw.textbbox((0, 0), text, font=font, stroke_width=border_width)
        tw = max(1, bbox[2] - bbox[0])
        th = max(1, bbox[3] - bbox[1])
    except Exception:
        tw = max(1, len(text) * font_size)
        th = max(1, int(font_size * 1.4))

    pad = border_width + int(font_size * 0.6) + 20
    canvas_w = tw + pad * 2 + int(font_size * len(text) * 0.15)
    canvas_h = th + pad * 2
    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))

    rendered = False
    if HAS_PILMOJI:
        try:
            with Pilmoji(canvas) as pilmoji:
                if border_width > 0:
                    # Contorno suave em 8-16 direções (feito apenas 1x!)
                    steps = max(8, min(16, border_width * 4))
                    for k in range(steps):
                        ang = (2.0 * math.pi * k) / steps
                        dx = int(round(math.cos(ang) * border_width))
                        dy = int(round(math.sin(ang) * border_width))
                        pilmoji.text((pad + dx, pad + dy), text, font=font, fill=border_color + (255,))
                pilmoji.text((pad, pad), text, font=font, fill=text_color + (255,))
            rendered = True
        except Exception as e:
            print(f"⚠️ Fallback de texto nativo para '{text}' ({e})")

    if not rendered:
        draw = ImageDraw.Draw(canvas)
        draw.text(
            (pad, pad), text, font=font,
            fill=text_color + (255,),
            stroke_width=border_width,
            stroke_fill=border_color + (255,)
        )

    return rgba_pil_to_overlay(
        canvas,
        float(edit.get('x', 0)) - pad,
        float(edit.get('y', 0)) - pad,
        edit.get('startTime', 0),
        edit.get('endTime', 0),
    )

def build_image_overlay(edit, img_path):
    try:
        img = Image.open(img_path).convert("RGBA")
        iw = max(1, int(edit.get('width', 200)))
        ih = max(1, int(edit.get('height', 200)))
        img = img.resize((iw, ih), Image.Resampling.LANCZOS)
        return rgba_pil_to_overlay(
            img,
            float(edit.get('x', 0)),
            float(edit.get('y', 0)),
            edit.get('startTime', 0),
            edit.get('endTime', 0),
        )
    except Exception as e:
        print(f"⚠️ Erro ao preparar imagem '{img_path}': {e}")
        return None

def blend_overlay(frame, ov):
    fh, fw = frame.shape[:2]
    x0, y0 = ov['x'], ov['y']
    x1, y1 = x0 + ov['w'], y0 + ov['h']

    # Recorta se sair para fora do vídeo
    cx0, cy0 = max(0, x0), max(0, y0)
    cx1, cy1 = min(fw, x1), min(fh, y1)
    if cx0 >= cx1 or cy0 >= cy1:
        return

    ox0, oy0 = cx0 - x0, cy0 - y0
    ox1, oy1 = ox0 + (cx1 - cx0), oy0 + (cy1 - cy0)

    roi = frame[cy0:cy1, cx0:cx1].astype(np.float32)
    fg = ov['bgr'][oy0:oy1, ox0:ox1].astype(np.float32)
    a = ov['alpha'][oy0:oy1, ox0:ox1]
    frame[cy0:cy1, cx0:cx1] = np.clip(fg * a + roi * (1.0 - a), 0, 255).astype(np.uint8)

# Constrói o cache de overlays (mantém a ordem cronológica / camada)
print("🧩 Preparando cache de textos, emojis e imagens...")
cached_overlays = []
img_cursor = 0
for edit in EDITS_DATA:
    if edit.get('type') == 'text':
        ov = build_text_overlay(edit)
        if ov:
            cached_overlays.append(ov)
    elif edit.get('type') == 'image' and uploaded_image_names:
        # Tenta casar pelo nome original do arquivo; senão usa a ordem do upload
        hint = (edit.get('imageFileName') or '').lower()
        chosen = None
        if hint:
            for nm in uploaded_image_names:
                if nm.lower() == hint:
                    chosen = nm
                    break
        if not chosen:
            chosen = uploaded_image_names[img_cursor] if img_cursor < len(uploaded_image_names) else uploaded_image_names[0]
        img_cursor += 1
        ov = build_image_overlay(edit, chosen)
        if ov:
            cached_overlays.append(ov)

# ------------------------------------------------------------------------------
# [4/5] Processamento em PASSAGEM ÚNICA (OpenCV → Pipe FFmpeg + Áudio Original)
# ------------------------------------------------------------------------------
cap = cv2.VideoCapture(input_file)
width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1

use_gpu = has_nvenc()
audio_codec = probe_audio_codec(input_file)

print(f"🎬 [4/5] Renderizando {width}x{height} @ {fps:.2f}fps ({total_frames} frames)...")
print(f"   ⚙️ Encoder: {'GPU NVIDIA (h264_nvenc ' + NVENC_PRESET + ')' if use_gpu else 'CPU (libx264 ' + SPEED_PRESET + ')'}")
if audio_codec in ('aac', 'mp3', 'ac3'):
    print(f"   🔊 Áudio: '{audio_codec}' copiado diretamente (sem perda e instantâneo!)")
    audio_args = ['-map', '1:a:0?', '-c:a', 'copy']
elif audio_codec:
    print(f"   🔊 Áudio: convertendo '{audio_codec}' para AAC junto na mesma passagem")
    audio_args = ['-map', '1:a:0?', '-c:a', 'aac', '-b:a', '192k']
else:
    print("   ℹ️ Vídeo original sem faixa de áudio detectada.")
    audio_args = []

if use_gpu:
    video_codec_args = ['-c:v', 'h264_nvenc', '-preset', NVENC_PRESET, '-cq', '19', '-b:v', '0']
else:
    video_codec_args = ['-c:v', 'libx264', '-preset', SPEED_PRESET, '-crf', CRF_VALUE]

# Garante dimensões pares exigidas pelo H.264/yuv420p sem deslocar overlays
vf_args = ['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2'] if (width % 2 != 0 or height % 2 != 0) else []

ffmpeg_cmd = [
    'ffmpeg', '-y', '-hide_banner', '-loglevel', 'warning',
    '-f', 'rawvideo',
    '-vcodec', 'rawvideo',
    '-pix_fmt', 'bgr24',
    '-s', f'{width}x{height}',
    '-r', f'{fps:.6f}',
    '-i', '-',          # Entrada 0: frames já processados do OpenCV
    '-i', input_file,   # Entrada 1: áudio original direto do arquivo
    '-map', '0:v:0',
    *audio_args,
    *vf_args,
    *video_codec_args,
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-shortest',
    final_file
]

ffmpeg_proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE)

frame_idx = 0
last_pct = -1
try:
    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break

        current_time = frame_idx / fps

        # Aplica brilho, contraste, saturação e nitidez somente se houver alteração
        if NEED_ADJUSTMENTS:
            frame = apply_adjustments(frame)

        # Aplica somente os overlays ativos neste frame (usando cache!)
        for ov in cached_overlays:
            if ov['start'] <= current_time <= ov['end']:
                blend_overlay(frame, ov)

        ffmpeg_proc.stdin.write(frame.tobytes())
        frame_idx += 1

        pct = int((frame_idx / total_frames) * 100)
        if pct >= last_pct + 5 or frame_idx == total_frames:
            print(f"   Progresso: {min(100, pct)}% ({frame_idx}/{total_frames} frames)")
            last_pct = pct
finally:
    cap.release()
    if ffmpeg_proc.stdin:
        ffmpeg_proc.stdin.close()
    ret_code = ffmpeg_proc.wait()

if ret_code != 0:
    raise RuntimeError(f"FFmpeg retornou erro (código {ret_code}). Verifique os logs acima.")

size_mb = os.path.getsize(final_file) / (1024 * 1024) if os.path.exists(final_file) else 0
print(f"✅ [5/5] Vídeo final pronto com áudio integrado! ({size_mb:.1f} MB) Iniciando download...")
files.download(final_file)
`;
  };

  const scriptContent = generateColabScript();

  const handleCopyScript = () => {
    navigator.clipboard.writeText(scriptContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleDownloadNotebook = () => {
    const notebookJson = {
      nbformat: 4,
      nbformat_minor: 0,
      metadata: {
        colab: { name: 'Thumbnail_Booster_Colab.ipynb' },
        kernelspec: { display_name: 'Python 3', name: 'python3' },
      },
      cells: [
        {
          cell_type: 'markdown',
          metadata: {},
          source: [
            '# 🚀 Thumbnail Booster - Pipeline Colab Otimizado\n',
            '1. (Opcional, mas recomendado) Ative **GPU T4** em *Ambiente de execução → Alterar tipo de ambiente de execução*.\n',
            '2. Execute a célula abaixo: primeiro envie as **imagens** (se houver) e depois o **vídeo**. Todo o restante (dependências, ajustes de cor/nitidez, áudio original e download) é 100% automático!',
          ],
        },
        {
          cell_type: 'code',
          execution_count: null,
          metadata: {},
          outputs: [],
          source: scriptContent.split('\n').map((l) => l + '\n'),
        },
      ],
    };

    const blob = new Blob([JSON.stringify(notebookJson, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Thumbnail_Booster_Colab.ipynb';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-3xl mx-auto mt-8">
      <div className="bg-[#212121] rounded-xl p-8 shadow-lg border border-[#3d3d3d] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Sparkles className="text-sky-400" /> Exportar via Google Colab
          </h2>
          <a
            href="https://colab.research.google.com"
            target="_blank"
            rel="noreferrer"
            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
          >
            <span>Abrir Colab</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {/* Velocidade de Processamento (FFmpeg Preset) */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-200">
            <Gauge className="w-4 h-4 text-sky-400" />
            <span>Velocidade de processamento (sem perder qualidade visual)</span>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            {SPEED_OPTIONS.map((opt) => {
              const active = speedPreset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSpeedPreset(opt.id)}
                  className={`text-left p-3.5 rounded-lg border transition-all ${
                    active
                      ? 'bg-sky-500/15 border-sky-400 text-white shadow-sm'
                      : 'bg-[#1a1a1a] border-[#3d3d3d] text-gray-300 hover:border-gray-500'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-sm flex items-center gap-1.5">
                      {opt.id === 'ultrafast' && <Zap className="w-3.5 h-3.5 text-amber-400" />}
                      {opt.label}
                    </span>
                    <span
                      className={`text-[10px] font-medium ${
                        active ? 'text-sky-300' : 'text-gray-500'
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400 leading-snug">{opt.desc}</p>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-gray-400">
            Os presets usam qualidade constante (CRF 18): mudar para <strong className="text-gray-200">Fast</strong> ou{' '}
            <strong className="text-gray-200">Ultra Fast</strong> acelera a exportação sem perder nitidez — apenas deixa o arquivo final um pouco maior. Se você ativar a <strong className="text-gray-200">GPU T4</strong> no Colab, o script também ativa aceleração por hardware (<code className="text-sky-300">h264_nvenc</code>) automaticamente.
          </p>
        </div>

        {/* Resumo das melhorias aplicadas */}
        <div className="bg-sky-500/10 border border-sky-500/20 rounded-lg p-4 text-xs text-sky-200 space-y-2">
          <p className="font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-sky-400" />
            Como funciona este pipeline otimizado:
          </p>
          <ol className="list-decimal list-inside space-y-1 text-gray-300">
            <li>
              <strong>Imagens primeiro, vídeo depois:</strong>{' '}
              {imageEditsCount > 0
                ? `ele pede as ${imageEditsCount} imagem(ns) antes do vídeo para você concluir os uploads rápidos e ficar tranquilo enquanto o vídeo sobe.`
                : 'como não há imagens sobrepostas neste projeto, ele pede direto apenas o vídeo.'}
            </li>
            <li>
              <strong>Áudio junto desde o início (passagem única):</strong> os frames saem do OpenCV direto para o FFmpeg com o áudio original copiado sem re-encodar (sem arquivo temporário nem segunda conversão).
            </li>
            <li>
              <strong>Mais velocidade com cache:</strong> textos com emojis, contornos e imagens são renderizados apenas 1 vez antes do loop, e os ajustes de brilho, contraste, saturação e nitidez usam LUT rápida.
            </li>
          </ol>
        </div>

        <div className="flex flex-col sm:flex-row gap-4">
          <button
            onClick={onBack}
            className="px-4 py-3 border border-[#3d3d3d] hover:bg-[#3d3d3d] rounded-md font-medium transition-colors text-sm"
          >
            Voltar
          </button>

          <button
            onClick={handleCopyScript}
            className="flex-1 bg-[#3d3d3d] hover:bg-[#4d4d4d] text-white px-4 py-3 rounded-md font-medium transition-colors flex items-center justify-center gap-2 text-sm"
          >
            {copied ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Script Copiado!' : 'Copiar Script Python (.py)'}
          </button>

          <button
            onClick={handleDownloadNotebook}
            className="flex-1 bg-sky-600 hover:bg-sky-500 text-white px-4 py-3 rounded-md font-medium transition-colors flex items-center justify-center gap-2 text-sm shadow-lg shadow-sky-500/20"
          >
            <Download className="w-4 h-4" /> Baixar Notebook (.ipynb)
          </button>
        </div>

        <div className="relative">
          <div className="text-xs text-gray-400 mb-1 flex flex-wrap justify-between items-center gap-2">
            <span>Prévia do Script Gerado:</span>
            <span className="font-mono text-sky-400">
              {project.edits.length} edições • {selectedSpeed.label} • Áudio integrado
            </span>
          </div>
          <textarea
            readOnly
            value={scriptContent}
            className="w-full h-56 bg-[#0f0f0f] border border-[#3d3d3d] rounded-lg p-4 text-xs font-mono text-gray-300 resize-none focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
