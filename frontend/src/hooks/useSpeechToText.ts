import { useState, useRef, useEffect } from 'react';

interface SpeechToTextHook {
  isTranscribing: boolean;
  transcript: string;
  recognitionError: string | null;
  startRecognition: () => void;
  stopRecognition: () => void;
  clearTranscript: () => void;
}

export const useSpeechToText = (): SpeechToTextHook => {
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<string>('');
  const [recognitionError, setRecognitionError] = useState<string | null>(null);
  const recognitionRef = useRef<any | null>(null);

  useEffect(() => {
    if ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window) {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRecognition();

      recognition.continuous = false; // Only get a single result
      recognition.interimResults = true; // Get interim results
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        setIsTranscribing(true);
        setRecognitionError(null);
        setTranscript('');
      };

      recognition.onresult = (event: { resultIndex: any; results: string | any[]; }) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const result = event.results[i];
          if (result.isFinal) {
            finalTranscript += result[0].transcript;
          } else {
            interimTranscript += result[0].transcript;
          }
        }
        setTranscript(finalTranscript || interimTranscript);
      };

      recognition.onerror = (event: { error: any; }) => {
        setRecognitionError(`Speech recognition error: ${event.error}`);
        console.error('Speech recognition error:', event);
        setIsTranscribing(false);
        recognition.stop();
      };

      recognition.onend = () => {
        setIsTranscribing(false);
      };

      recognitionRef.current = recognition;
    } else {
      setRecognitionError('Speech Recognition not supported in this browser.');
    }

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, []);

  const startRecognition = () => {
    if (recognitionRef.current && !isTranscribing) {
      setTranscript('');
      recognitionRef.current.start();
    }
  };

  const stopRecognition = () => {
    if (recognitionRef.current && isTranscribing) {
      recognitionRef.current.stop();
    }
  };

  const clearTranscript = () => {
    setTranscript('');
  };

  return {
    isTranscribing,
    transcript,
    recognitionError,
    startRecognition,
    stopRecognition,
    clearTranscript,
  };
};
