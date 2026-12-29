import React, { useState, useRef, useEffect } from 'react';
import { ProjectState } from '../types';
import * as Mp4Muxer from 'mp4-muxer';
import { Download, Film, Sparkles, Volume2 } from 'lucide-react';

declare var AudioEncoder: any;
declare var AudioData: any;
declare var VideoEncoder: any;
declare var VideoFrame: any;

interface Props {
  project: ProjectState;
  onBack: () => void;
  onGoToStep: (step: number) => void;
}

// Aplica nitidez (convolução 3x3) no canvas local quando sharpness > 100
function applyCanvasSharpness(ctx: CanvasRenderingContext2D, width: number, height: number, sharpness: number) {
  if (sharpness <= 100) return;
  const amount = ((sharpness - 100) / 100) * 0.8;
  const center = 1 + 4 * amount;
  const imageData = ctx.getImageData(0, 0, width, height);
  const src = imageData.data;
  const dst = new Uint8ClampedArray(src);
  const stride = width * 4;

  for (let y = 1; y < height - 1; y++) {
    const row = y * stride;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x * 4;
      for (let c = 0; c < 3; c++) {
        const val =
          src[i + c] * center -
          amount * (src[i - stride + c] + src[i + stride + c] + src[i - 4 + c] + src[i + 4 + c]);
        dst[i + c] = val;
      }
    }
  }
  imageData.data.set(dst);
  ctx.putImageData(imageData, 0, 0);
}

export default function ExportPanel({ project, onBack, onGoToStep }: Props) {
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [resolution, setResolution] = useState<'original' | '720' | '480'>('original');
  const [loadedImages, setLoadedImages] = useState<Record<string, HTMLImageElement>>({});

  useEffect(() => {
    const loadImages = async () => {
      const images: Record<string, HTMLImageElement> = {};
      for (const edit of project.edits) {
        if (edit.type === 'image' && edit.imageUrl) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise((resolve) => {
            img.onload = resolve;
            img.onerror = resolve;
            img.src = edit.imageUrl!;
          });
          images[edit.id] = img;
        }
      }
      setLoadedImages(images);
    };
    loadImages();
  }, [project.edits]);

  const startExport = async () => {
    if (!project.videoFile) return;

    setIsExporting(true);
    setProgress(0);
    setStatus('Preparando...');
    setError(null);
    setDownloadUrl(null);

    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    try {
      const video = document.createElement('video');
      video.src = URL.createObjectURL(project.videoFile);
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = 'anonymous';

      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = reject;
      });

      let targetWidth = video.videoWidth;
      let targetHeight = video.videoHeight;

      if (resolution === '720' && targetHeight > 720) {
        targetWidth = Math.round((720 / targetHeight) * targetWidth);
        targetHeight = 720;
      } else if (resolution === '480' && targetHeight > 480) {
        targetWidth = Math.round((480 / targetHeight) * targetWidth);
        targetHeight = 480;
      }

      const width = targetWidth % 2 === 0 ? targetWidth : targetWidth - 1;
      const height = targetHeight % 2 === 0 ? targetHeight : targetHeight - 1;

      const fps = 30;
      const duration = project.duration || video.duration || 1;
      const totalFrames = Math.max(1, Math.floor(duration * fps));

      // Decodifica áudio automaticamente para incluir junto ao vídeo
      let audioBuffer: AudioBuffer | null = null;
      setStatus('Preparando faixa de áudio original...');
      try {
        const arrayBuffer = await project.videoFile.arrayBuffer();
        const audioCtx = new AudioContext();
        audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      } catch (e) {
        console.warn('Sem áudio decodificável no arquivo, exportando vídeo apenas.', e);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Não foi possível inicializar o canvas de renderização.');

      const muxerTarget = new Mp4Muxer.ArrayBufferTarget();
      const muxerOptions: any = {
        target: muxerTarget,
        video: {
          codec: 'avc',
          width,
          height,
        },
        fastStart: 'in-memory',
      };

      if (audioBuffer) {
        muxerOptions.audio = {
          codec: 'aac',
          numberOfChannels: audioBuffer.numberOfChannels,
          sampleRate: audioBuffer.sampleRate,
        };
      }

      const muxer = new Mp4Muxer.Muxer(muxerOptions);

      const videoEncoder = new VideoEncoder({
        output: (chunk: any, meta: any) => muxer.addVideoChunk(chunk, meta),
        error: (e: any) => {
          console.error(e);
          setError('Erro no encoder de vídeo: ' + e.message);
        },
      });

      videoEncoder.configure({
        codec: 'avc1.42001f',
        width,
        height,
        bitrate: resolution === '480' ? 2_000_000 : resolution === '720' ? 3_500_000 : 5_000_000,
        framerate: fps,
      });

      let audioEncoder: any = null;
      if (audioBuffer) {
        audioEncoder = new AudioEncoder({
          output: (chunk: any, meta: any) => muxer.addAudioChunk(chunk, meta),
          error: (e: any) => console.error('AudioEncoder error', e),
        });
        audioEncoder.configure({
          codec: 'mp4a.40.2',
          sampleRate: audioBuffer.sampleRate,
          numberOfChannels: audioBuffer.numberOfChannels,
          bitrate: 128000,
        });
      }

      setStatus('Processando vídeo com áudio integrado...');

      const adj = {
        brightness: project.adjustments.brightness ?? 100,
        contrast: project.adjustments.contrast ?? 100,
        saturation: project.adjustments.saturation ?? 100,
        sharpness: project.adjustments.sharpness ?? 100,
      };
      const softenBlurPx = adj.sharpness < 100 ? ((100 - adj.sharpness) / 100) * 2.5 : 0;
      const cssFilter = [
        `brightness(${adj.brightness}%)`,
        `contrast(${adj.contrast}%)`,
        `saturate(${adj.saturation}%)`,
        softenBlurPx > 0 ? `blur(${softenBlurPx.toFixed(2)}px)` : '',
      ]
        .filter(Boolean)
        .join(' ');

      let lastTime = -1;

      for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
        if (signal.aborted) throw new Error('Exportação cancelada');

        const currentTime = frameIndex / fps;
        if (currentTime !== lastTime) {
          video.currentTime = currentTime;
          await new Promise<void>((resolve) => {
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              resolve();
            };
            video.addEventListener('seeked', onSeeked);
            setTimeout(() => {
              video.removeEventListener('seeked', onSeeked);
              resolve();
            }, 500);
          });
          lastTime = currentTime;
        }

        ctx.filter = cssFilter;
        ctx.drawImage(video, 0, 0, width, height);
        ctx.filter = 'none';

        if (adj.sharpness > 100) {
          applyCanvasSharpness(ctx, width, height, adj.sharpness);
        }

        const activeEdits = project.edits.filter(
          (e) => currentTime >= e.startTime && currentTime <= e.endTime
        );

        const scaleX = width / video.videoWidth;
        const scaleY = height / video.videoHeight;

        for (const edit of activeEdits) {
          if (edit.type === 'text' && edit.content) {
            const fontSize = (edit.style?.fontSize || 48) * scaleY;
            ctx.font = `${fontSize}px ${edit.style?.fontFamily || 'Impact'}`;
            ctx.fillStyle = edit.style?.color || '#ffffff';
            ctx.strokeStyle = edit.style?.borderColor || '#000000';
            ctx.lineWidth = (edit.style?.borderWidth ?? 2) * scaleY;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';

            if (ctx.lineWidth > 0) {
              ctx.strokeText(edit.content, edit.x * scaleX, edit.y * scaleY);
            }
            ctx.fillText(edit.content, edit.x * scaleX, edit.y * scaleY);
          } else if (edit.type === 'image' && loadedImages[edit.id]) {
            const img = loadedImages[edit.id];
            ctx.drawImage(
              img,
              edit.x * scaleX,
              edit.y * scaleY,
              (edit.width || 200) * scaleX,
              (edit.height || 200) * scaleY
            );
          }
        }

        const timestamp = (frameIndex * 1e6) / fps;
        const frame = new VideoFrame(canvas, { timestamp });
        videoEncoder.encode(frame, { keyFrame: frameIndex % 30 === 0 });
        frame.close();

        if (frameIndex % 15 === 0) {
          setProgress(Math.round((frameIndex / totalFrames) * (audioBuffer ? 70 : 100)));
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      await videoEncoder.flush();

      if (audioBuffer && audioEncoder) {
        setStatus('Integrando áudio ao MP4...');
        const sampleRate = audioBuffer.sampleRate;
        const numberOfChannels = audioBuffer.numberOfChannels;
        const samplesToProcess = Math.min(audioBuffer.length, Math.floor(duration * sampleRate));

        const frameSize = 1024;
        for (let i = 0; i < samplesToProcess; i += frameSize) {
          if (signal.aborted) throw new Error('Exportação cancelada');
          const frames = Math.min(frameSize, samplesToProcess - i);
          const timestamp = (i / sampleRate) * 1e6;

          const planarData = new Float32Array(frames * numberOfChannels);
          for (let c = 0; c < numberOfChannels; c++) {
            const channelData = audioBuffer.getChannelData(c);
            planarData.set(channelData.subarray(i, i + frames), c * frames);
          }

          const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate,
            numberOfFrames: frames,
            numberOfChannels,
            timestamp,
            data: planarData,
          });

          audioEncoder.encode(audioData);
          audioData.close();

          if (i % (frameSize * 100) === 0) {
            setProgress(70 + Math.round((i / samplesToProcess) * 30));
            await new Promise((r) => setTimeout(r, 0));
          }
        }
        await audioEncoder.flush();
      }

      setStatus('Finalizando arquivo MP4...');
      muxer.finalize();

      const buffer = muxerTarget.buffer;
      const blob = new Blob([buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);

      setDownloadUrl(url);
      setStatus('Concluído!');
      setProgress(100);
    } catch (err: any) {
      if (err.message !== 'Exportação cancelada') {
        setError(err.message || 'Erro desconhecido durante a exportação.');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const cancelExport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  return (
    <div className="max-w-3xl mx-auto mt-8">
      <div className="bg-[#212121] rounded-xl p-8 shadow-lg border border-[#3d3d3d]">
        <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
          <Download className="text-[#ff0000]" /> Exportar Vídeo
        </h2>

        {!isExporting && !downloadUrl && (
          <div className="space-y-6">
            {/* Opção principal recomendada: Google Colab */}
            <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-bold text-white flex items-center gap-2 text-base">
                    <Sparkles className="w-5 h-5 text-sky-400" />
                    Exportação via Google Colab (Recomendado)
                  </h3>
                  <p className="text-xs text-gray-300 mt-1 leading-relaxed">
                    Processa o vídeo completo já com o áudio original em passagem única, resolução original, suporte a emojis/acentos e presets de velocidade (<strong className="text-sky-300">Medium</strong>, <strong className="text-sky-300">Fast</strong> e <strong className="text-sky-300">Ultra Fast</strong>).
                  </p>
                </div>
              </div>
              <button
                onClick={() => onGoToStep(5)}
                className="w-full py-3 bg-sky-600 hover:bg-sky-500 text-white rounded-md font-semibold transition-colors flex items-center justify-center gap-2 text-sm shadow-lg shadow-sky-500/20"
              >
                <Sparkles className="w-4 h-4" />
                <span>Continuar para o Google Colab</span>
              </button>
            </div>

            {/* Opção alternativa: Exportação local completa com áudio */}
            <div className="bg-[#1a1a1a] p-5 rounded-xl border border-[#3d3d3d] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-gray-200 flex items-center gap-2">
                  <Film className="w-4 h-4 text-[#ff0000]" />
                  Exportação Local no Navegador (Vídeo completo + Áudio)
                </h3>
                <span className="flex items-center gap-1 text-xs text-green-400">
                  <Volume2 className="w-3.5 h-3.5" /> Áudio incluído automaticamente
                </span>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-gray-400 block">Resolução</label>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as any)}
                  className="w-full bg-[#0f0f0f] border border-[#3d3d3d] rounded-md p-2.5 text-sm text-white focus:border-[#ff0000] focus:outline-none"
                >
                  <option value="original">Original</option>
                  <option value="720">720p (Mais rápido)</option>
                  <option value="480">480p (Mais leve)</option>
                </select>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  onClick={onBack}
                  className="px-4 py-2.5 border border-[#3d3d3d] hover:bg-[#3d3d3d] rounded-md font-medium transition-colors text-sm"
                >
                  Voltar ao Editor
                </button>
                <button
                  onClick={startExport}
                  className="flex-1 bg-[#ff0000] hover:bg-[#cc0000] text-white px-4 py-2.5 rounded-md font-medium transition-colors flex items-center justify-center gap-2 text-sm"
                >
                  <Download className="w-4 h-4" /> Exportar Localmente (MP4)
                </button>
              </div>
            </div>
          </div>
        )}

        {isExporting && (
          <div className="space-y-4">
            <div className="flex justify-between text-sm font-medium text-gray-300">
              <span>{status}</span>
              <span>{progress}%</span>
            </div>
            <div className="w-full bg-[#0f0f0f] rounded-full h-3 overflow-hidden">
              <div
                className="bg-[#ff0000] h-full transition-all duration-300 ease-out"
                style={{ width: `${progress}%` }}
              ></div>
            </div>
            <button
              onClick={cancelExport}
              className="w-full mt-4 px-4 py-2 border border-red-500 text-red-500 hover:bg-red-500/10 rounded-md font-medium transition-colors"
            >
              Cancelar
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4 p-4 bg-red-500/10 border border-red-500 rounded-lg text-red-500 text-sm">
            {error}
          </div>
        )}

        {downloadUrl && (
          <div className="space-y-6 text-center">
            <div className="w-16 h-16 bg-green-500/20 text-green-500 rounded-full flex items-center justify-center mx-auto">
              <Download className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white mb-2">Vídeo Pronto!</h3>
              <p className="text-gray-400 text-sm">
                O vídeo completo com áudio integrado foi exportado com sucesso.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-4">
              <button
                onClick={() => {
                  setDownloadUrl(null);
                  setProgress(0);
                }}
                className="flex-1 px-4 py-3 border border-[#3d3d3d] hover:bg-[#3d3d3d] rounded-md font-medium transition-colors"
              >
                Fazer Nova Exportação
              </button>
              <a
                href={downloadUrl}
                download="video_thumbnail_booster.mp4"
                className="flex-1 bg-green-600 hover:bg-green-700 text-white px-4 py-3 rounded-md font-medium transition-colors flex items-center justify-center gap-2"
              >
                <Download className="w-5 h-5" /> Baixar MP4
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
