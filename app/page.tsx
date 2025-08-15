'use client';

import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Session,
} from '@google/genai';
import { useEffect, useRef, useState } from 'react';
import { createBlob, decode, decodeAudioData } from '../lib/utils';
import styles from './page.module.css';

export default function HomePage() {
  const [status, setStatus] = useState('Klik ikon mikrofon untuk memulai');
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState('');

  const sessionRef = useRef<Session | null>(null);
  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const scriptProcessorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  useEffect(() => {
    // Initialize AudioContexts on component mount
    if (!inputAudioContextRef.current) {
      inputAudioContextRef.current = new (window.AudioContext ||
        (window as any).webkitAudioContext)({ sampleRate: 16000 });
    }
    if (!outputAudioContextRef.current) {
      outputAudioContextRef.current = new (window.AudioContext ||
        (window as any).webkitAudioContext)({ sampleRate: 24000 });
    }

    // Cleanup on unmount
    return () => {
      stopRecording();
      sessionRef.current?.close();
      inputAudioContextRef.current?.close();
      outputAudioContextRef.current?.close();
    };
  }, []);

  const initSession = async () => {
    setError('');
    setStatus('Menghubungkan...');
    try {
      const client = new GoogleGenAI({
        apiKey: process.env.API_KEY,
      });

      sessionRef.current = await client.live.connect({
        model: 'gemini-2.5-flash-preview-native-audio-dialog',
        callbacks: {
          onopen: () => {
            setStatus('Terhubung. Silakan berbicara.');
          },
          onmessage: async (message: LiveServerMessage) => {
            const audio =
              message.serverContent?.modelTurn?.parts[0]?.inlineData;

            if (audio && outputAudioContextRef.current) {
              const outputAudioContext = outputAudioContextRef.current;
              nextStartTimeRef.current = Math.max(
                nextStartTimeRef.current,
                outputAudioContext.currentTime
              );

              const audioBuffer = await decodeAudioData(
                decode(audio.data),
                outputAudioContext,
                24000,
                1
              );
              const source = outputAudioContext.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(outputAudioContext.destination);
              source.addEventListener('ended', () => {
                outputSourcesRef.current.delete(source);
              });

              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              outputSourcesRef.current.add(source);
            }

            const interrupted = message.serverContent?.interrupted;
            if (interrupted) {
              for (const source of outputSourcesRef.current.values()) {
                source.stop();
              }
              outputSourcesRef.current.clear();
              nextStartTimeRef.current = 0;
            }
          },
          onerror: (e: ErrorEvent) => {
            console.error(e);
            setError(`Koneksi error: ${e.message}`);
            stopRecording();
          },
          onclose: (e: CloseEvent) => {
             console.log('close', e);
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Sinta' } },
            languageCode: 'id-ID',
          },
        },
      });
    } catch (e: any) {
      console.error(e);
      setError(`Gagal memulai sesi: ${e.message}`);
      setStatus('Gagal. Coba lagi.');
    }
  };

  const startRecording = async () => {
    if (!inputAudioContextRef.current) return;
    
    await initSession();
    setIsRecording(true);
    setStatus('Meminta akses mikrofon...');

    try {
      await inputAudioContextRef.current.resume();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      setStatus('Akses diberikan. Mulai merekam...');

      sourceNodeRef.current =
        inputAudioContextRef.current.createMediaStreamSource(stream);
      const bufferSize = 256;
      scriptProcessorNodeRef.current =
        inputAudioContextRef.current.createScriptProcessor(bufferSize, 1, 1);

      scriptProcessorNodeRef.current.onaudioprocess = (audioProcessingEvent) => {
        if (!isRecording) return;
        const inputBuffer = audioProcessingEvent.inputBuffer;
        const pcmData = inputBuffer.getChannelData(0);
        sessionRef.current?.sendRealtimeInput({ media: createBlob(pcmData) });
      };

      sourceNodeRef.current.connect(scriptProcessorNodeRef.current);
      scriptProcessorNodeRef.current.connect(inputAudioContextRef.current.destination);
    } catch (err: any) {
      console.error('Error starting recording:', err);
      setError(`Error: ${err.message}`);
      stopRecording();
    }
  };

  const stopRecording = () => {
    setIsRecording(false);
    setStatus('Klik ikon mikrofon untuk memulai');

    scriptProcessorNodeRef.current?.disconnect();
    sourceNodeRef.current?.disconnect();
    scriptProcessorNodeRef.current = null;
    sourceNodeRef.current = null;

    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;

    sessionRef.current?.close();
    sessionRef.current = null;
  };

  const toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  return (
    <main className={styles.main}>
      <div className={styles.container}>
        <h1 className={styles.title}>Asisten AI Bahasa Indonesia</h1>
        <p className={styles.description}>
          Didukung oleh Gemini
        </p>

        <div className={styles.micContainer}>
          <button
            className={`${styles.micButton} ${isRecording ? styles.recording : ''}`}
            onClick={toggleRecording}
            aria-label={isRecording ? 'Stop Recording' : 'Start Recording'}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"></path>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
              <line x1="12" x2="12" y1="19" y2="22"></line>
            </svg>
          </button>
        </div>

        <p className={styles.status} role="status">
          {error ? <span className={styles.error}>{error}</span> : status}
        </p>
      </div>
    </main>
  );
}
