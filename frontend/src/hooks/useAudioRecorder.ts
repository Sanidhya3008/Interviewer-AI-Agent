import { useState, useRef, useEffect } from 'react';

interface AudioRecorderHook {
  isRecording: boolean;
  audioBlob: Blob | null;
  audioURL: string | null;
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<Blob | null>;
  clearRecording: () => void;
  recordingError: string | null;
  mediaRecorder: MediaRecorder | null; // Expose mediaRecorder for waveform visualization
}

export const useAudioRecorder = (): AudioRecorderHook => {
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioURL, setAudioURL] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const getMediaRecorder = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);

      mediaRecorder.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = () => {
        const fullBlob = new Blob(audioChunksRef.current, { type: mediaRecorder.mimeType });
        setAudioBlob(fullBlob);
        setAudioURL(URL.createObjectURL(fullBlob));
        audioChunksRef.current = []; // Clear chunks for next recording
      };

      mediaRecorder.onerror = (event) => {
        setRecordingError(`MediaRecorder error: ${event.type}`);
        console.error('MediaRecorder error:', event);
        setIsRecording(false);
      };

      mediaRecorderRef.current = mediaRecorder;
      return mediaRecorder;
    } catch (err: any) {
      setRecordingError(`Failed to get microphone access: ${err.message}`);
      console.error('Microphone access error:', err);
      return null;
    }
  };

  useEffect(() => {
    // Initialize MediaRecorder when component mounts
    getMediaRecorder();

    // Clean up URL object on unmount or when audioURL changes
    return () => {
      if (audioURL) {
        URL.revokeObjectURL(audioURL);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (mediaRecorderRef.current) {
        // Stop all tracks on the stream to release microphone
        mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      }
    };
  }, []); // Run only once on mount

  const startRecording = async () => {
    if (!mediaRecorderRef.current) {
      // Try to get media recorder again if it failed previously
      await getMediaRecorder();
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'inactive') {
      setRecordingError(null);
      audioChunksRef.current = []; // Ensure chunks are clear before starting
      mediaRecorderRef.current.start();
      setIsRecording(true);
    } else if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      setRecordingError("Already recording.");
    }
  };

  const stopRecording = async () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      // Wait for onstop event to set audioBlob and audioURL
      return new Promise<Blob | null>((resolve) => {
        mediaRecorderRef.current!.onstop = () => {
          const fullBlob = new Blob(audioChunksRef.current, { type: 'audio/wav' });
          setAudioBlob(fullBlob);
          setAudioURL(URL.createObjectURL(fullBlob));
          audioChunksRef.current = [];
          resolve(fullBlob);
        };
      });
    }
    return null;
  };

  const clearRecording = () => {
    if (audioURL) {
      URL.revokeObjectURL(audioURL);
    }
    setAudioBlob(null);
    setAudioURL(null);
  };

  return {
    isRecording,
    audioBlob,
    audioURL,
    startRecording,
    stopRecording,
    clearRecording,
    recordingError,
    mediaRecorder: mediaRecorderRef.current,
  };
};