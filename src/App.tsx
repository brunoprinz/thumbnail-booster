/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useCallback } from 'react';
import { Youtube } from 'lucide-react';
import { ProjectState, VideoEdit, VideoAdjustments } from './types';
import VideoUploader from './components/VideoUploader';
import GeminiIntegration from './components/GeminiIntegration';
import VideoEditor from './components/VideoEditor';
import ExportPanel from './components/ExportPanel';
import ColabExportPanel from './components/ColabExportPanel';

const STEP_LABELS = ['Vídeo', 'Gemini', 'Editor', 'Exportar', 'Colab'];

export default function App() {
  const [project, setProject] = useState<ProjectState>({
    videoFile: null,
    videoUrl: null,
    edits: [],
    adjustments: { brightness: 100, contrast: 100, saturation: 100, sharpness: 100 },
    duration: 0,
  });

  const [currentStep, setCurrentStep] = useState<number>(1);

  const handleVideoUpload = (file: File) => {
    const url = URL.createObjectURL(file);
    setProject((prev) => ({ ...prev, videoFile: file, videoUrl: url }));
    setCurrentStep(2);
  };

  const handleJsonImport = (edits: VideoEdit[], adjustments?: VideoAdjustments) => {
    setProject((prev) => ({
      ...prev,
      edits,
      adjustments: adjustments
        ? {
            brightness: adjustments.brightness ?? 100,
            contrast: adjustments.contrast ?? 100,
            saturation: adjustments.saturation ?? 100,
            sharpness: adjustments.sharpness ?? 100,
          }
        : prev.adjustments,
    }));
    setCurrentStep(3);
  };

  const updateProject = useCallback((updates: Partial<ProjectState>) => {
    setProject((prev) => ({ ...prev, ...updates }));
  }, []);

  return (
    <div className="min-h-screen bg-[#0f0f0f] text-white font-sans">
      <header className="bg-[#212121] border-b border-[#3d3d3d] px-6 py-4 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="bg-[#ff0000] rounded-lg p-1.5 flex items-center justify-center">
            <Youtube className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Thumbnail Booster</h1>
        </div>
        <div className="flex gap-2">
          {STEP_LABELS.map((label, idx) => {
            const step = idx + 1;
            const reached = currentStep >= step;
            return (
              <div
                key={step}
                title={`${step}. ${label}`}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
                  reached ? 'bg-[#ff0000] text-white' : 'bg-[#3d3d3d] text-gray-400'
                }`}
              >
                {step}
              </div>
            );
          })}
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6">
        {currentStep === 1 && <VideoUploader onUpload={handleVideoUpload} />}
        {currentStep === 2 && (
          <GeminiIntegration onImport={handleJsonImport} onSkip={() => setCurrentStep(3)} />
        )}
        {currentStep === 3 && (
          <VideoEditor
            project={project}
            updateProject={updateProject}
            onNext={() => setCurrentStep(4)}
            onBack={() => setCurrentStep(2)}
          />
        )}
        {currentStep === 4 && (
          <ExportPanel
            project={project}
            onBack={() => setCurrentStep(3)}
            onGoToStep={(step) => setCurrentStep(step)}
          />
        )}
        {currentStep === 5 && (
          <ColabExportPanel
            project={project}
            onBack={() => setCurrentStep(4)}
          />
        )}
      </main>
    </div>
  );
}
