import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';

import InterviewerVideo from '../components/interview/InterviewerVideo';
import CandidateCamera from '../components/interview/CandidateCamera';
import Icon from '../components/ui/Icon'; // Import the shared Icon component
import { useInterview } from '../lib/InterviewContext';
import { getNextQuestion, submitAudio, finishSession, getAudioFile } from '../lib/api';
import type { SubmitAnswerResponse } from '../lib/api';
import { useAudioRecorder } from '../hooks/useAudioRecorder';

const InterviewPage: React.FC = () => {
  const navigate = useNavigate();
  const { 
    state: { sessionId, conversationHistory, interviewerSpeaking, typingIndicator, currentQuestionType }, 
    addMessage, 
    setInterviewerSpeaking, 
    setTypingIndicator,
    setCurrentQuestionType,
  } = useInterview();

  const { isRecording, startRecording, stopRecording, recordingError, mediaRecorder } = useAudioRecorder();

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [interviewTime, setInterviewTime] = useState(0);
  const [isCameraOn, setIsCameraOn] = useState(true); // New state for camera toggle
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);

  // Timer effect
  useEffect(() => {
    const timer = setInterval(() => setInterviewTime(t => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  // Waveform effect
  useEffect(() => {
    if (!isRecording || !mediaRecorder || !waveformCanvasRef.current) return;

    const audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource((mediaRecorder as any).stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    const canvas = waveformCanvasRef.current;
    const canvasCtx = canvas.getContext('2d');
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    let animationFrameId: number;

    const draw = () => {
      animationFrameId = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);

      if (canvasCtx) {
        canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
        canvasCtx.lineWidth = 2;
        canvasCtx.strokeStyle = 'rgba(59, 130, 246, 0.7)';
        canvasCtx.beginPath();

        const sliceWidth = canvas.width * 1.0 / bufferLength;
        let x = 0;

        for (let i = 0; i < bufferLength; i++) {
          const v = dataArray[i] / 128.0;
          const y = v * canvas.height / 2;
          if (i === 0) {
            canvasCtx.moveTo(x, y);
          } else {
            canvasCtx.lineTo(x, y);
          }
          x += sliceWidth;
        }
        canvasCtx.lineTo(canvas.width, canvas.height / 2);
        canvasCtx.stroke();
      }
    };
    draw();

    return () => {
      cancelAnimationFrame(animationFrameId);
      audioContext.close();
    };
  }, [isRecording, mediaRecorder]);

  // Chat scroll effect
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [conversationHistory, typingIndicator]);

  const playInterviewerResponse = (text: string, ttsAudioPath?: string) => {
    if (ttsAudioPath) {
      const audio = new Audio(getAudioFile(ttsAudioPath));

      // If the user is recording, stop it immediately when the TTS starts playing.
      audio.onplay = () => {
        if (isRecording) {
          // stop and submit the recording before TTS takes over
          stopRecording().then((blob) => {
            if (blob) handleSubmitAudio(blob);
          }).catch((e) => console.error('Error stopping recording before TTS:', e));
        }
        setInterviewerSpeaking(true);
      };

      audio.onended = () => setInterviewerSpeaking(false);
      audio.onerror = () => {
        console.error("Error playing server TTS audio, falling back to browser TTS.");
        playBrowserTTS(text);
      };

      audio.play().catch(e => {
        console.error("Autoplay prevented for server TTS audio, falling back to browser TTS:", e);
        playBrowserTTS(text);
      });
    } else {
      playBrowserTTS(text);
    }
  };
  
  const playBrowserTTS = (text: string) => {
    if (!('speechSynthesis' in window)) {
      console.warn("Speech Synthesis not supported in this browser.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.9;
    utterance.onstart = () => {
      if (isRecording) {
        stopRecording()
          .then((blob) => {
            if (blob) handleSubmitAudio(blob);
          })
          .catch((e) =>
            console.error("Error stopping recording before browser TTS:", e)
          );
      }
      setInterviewerSpeaking(true);
    };
    utterance.onend = () => {
      setInterviewerSpeaking(false);
    };
    utterance.onerror = (event) => {
      console.error("SpeechSynthesisUtterance.onerror", event);
      setInterviewerSpeaking(false);
    };
    window.speechSynthesis.speak(utterance);
  };

  useEffect(() => {
    const FETCH_TIMEOUT_MS = 10_000; // consider a "fetching" lock stale after 10s

    const isFetchLocked = (key: string) => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return false;
        // raw is JSON: { status: 'fetching'|'done', ts: number }
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.status) return false;
        if (parsed.status === 'done') return true; // already fetched
        if (parsed.status === 'fetching') {
          const age = Date.now() - (parsed.ts || 0);
          return age < FETCH_TIMEOUT_MS; // still in-progress if younger than timeout
        }
        return false;
      } catch (e) {
        return false;
      }
    };

    const setFetchLock = (key: string, status: 'fetching' | 'done' | 'failed') => {
      try {
        const payload: any = { status, ts: Date.now() };
        localStorage.setItem(key, JSON.stringify(payload));
      } catch (e) {
        // ignore localStorage errors
      }
    };

    const fetchFirstQuestion = async () => {
      if (!sessionId) {
        setError("No session ID found. Please start a new interview.");
        navigate('/');
        return;
      }

      const fetchedKey = `interview_fetched_first_${sessionId}`;

      // If already done, skip
      if (isFetchLocked(fetchedKey) && (() => {
        try {
          const parsed = JSON.parse(localStorage.getItem(fetchedKey) || '{}');
          return parsed.status === 'done';
        } catch { return false; }
      })()) {
        return;
      }

      // If someone else is fetching (lock exists and not stale), skip
      if (isFetchLocked(fetchedKey) && (() => {
        try {
          const parsed = JSON.parse(localStorage.getItem(fetchedKey) || '{}');
          return parsed.status === 'fetching' && (Date.now() - (parsed.ts || 0)) < FETCH_TIMEOUT_MS;
        } catch { return false; }
      })()) {
        // Another mount is currently fetching; skip to avoid duplicate call
        return;
      }

      // Acquire lock (optimistic) before calling the API
      setFetchLock(fetchedKey, 'fetching');

      setIsLoading(true);
      setTypingIndicator(true);
      try {
        const response = await getNextQuestion(sessionId, true);

        if (response.ok && response.result.question) {
          addMessage({
            id: `msg-${Date.now()}-i`,
            sender: 'interviewer',
            text: response.result.question,
            timestamp: new Date(),
            type: 'greeting',
          });
          setCurrentQuestionType(response.result.type);
          playInterviewerResponse(response.result.question, response.result.tts_audio);

          // mark as done
          setFetchLock(fetchedKey, 'done');
        } else {
          // mark as failed so other mounts can retry
          setFetchLock(fetchedKey, 'failed');
          setError('Failed to get the first question.');
        }
      } catch (err: any) {
        // Clear or mark as failed so next attempt can try again
        setFetchLock(fetchedKey, 'failed');
        setError(err.message || 'An unexpected error occurred.');
      } finally {
        setIsLoading(false);
        setTypingIndicator(false);
      }
    };

    // only attempt fetch if we don't already have messages for this session
    if (sessionId && conversationHistory.length === 0) {
      fetchFirstQuestion();
    }
  }, [sessionId]); // only re-run when sessionId changes


  const handleFinishInterview = async () => {
    if (!sessionId) return;
    setIsLoading(true);
    setTypingIndicator(true);
    try {
      const feedbackResponse = await finishSession(sessionId);

      // Clear the "first question fetched" marker for this session so it doesn't leak
      try {
        localStorage.removeItem(`interview_fetched_first_${sessionId}`);
      } catch (e) {
        // ignore localStorage errors
      }

      if (feedbackResponse.ok && feedbackResponse.feedback) {
        navigate('/feedback', { state: { feedback: feedbackResponse.feedback } });
      } else {
        setError("Failed to get feedback.");
      }
    } catch (err: any) {
      setError(err.message || "An error occurred while finishing.");
    } finally {
      setIsLoading(false);
      setTypingIndicator(false);
    }
  };
  
  const handleAgentResponse = (response: SubmitAnswerResponse) => {
    if (response.ok) {
      if (response.result.transcript) {
        addMessage({
          id: `msg-${Date.now()}-c`,
          sender: 'candidate',
          text: response.result.transcript,
          timestamp: new Date(),
          type: 'answer',
        });
      }

      if (response.result.action === 'ask_followup' && response.result.follow_up) {
        addMessage({
          id: `msg-${Date.now()}-i-fu`,
          sender: 'interviewer',
          text: response.result.follow_up,
          timestamp: new Date(),
          type: 'followup',
        });
        setCurrentQuestionType('followup');
        playInterviewerResponse(response.result.follow_up, response.result.tts_audio);
      } else if (response.result.action === 'move_on' && response.result.next) {
        const { question, type, tts_audio } = response.result.next;
        if (question && type !== 'wrapup') {
          addMessage({
            id: `msg-${Date.now()}-i-next`,
            sender: 'interviewer',
            text: question,
            timestamp: new Date(),
            type: 'question',
          });
          setCurrentQuestionType(type);
          playInterviewerResponse(question, tts_audio);
        } else {
          addMessage({
            id: `msg-${Date.now()}-i-final`,
            sender: 'interviewer',
            text: question || "The interview is now complete. Please click 'Get Feedback' to see your results.",
            timestamp: new Date(),
            type: 'question',
          });
          setCurrentQuestionType('wrapup');
        }
      }
    } else {
      setError('Failed to get response from agent.');
    }
  };

  const handleSubmitAudio = async (audioBlob: Blob) => {
    if (!sessionId) return;
    setTypingIndicator(true);
    setIsLoading(true);
    try {
      const response = await submitAudio(sessionId, audioBlob, 'tiny', true);
      handleAgentResponse(response);
    } catch (err: any) {
      setError(err.message || 'An error occurred while submitting audio.');
    } finally {
      setTypingIndicator(false);
      setIsLoading(false);
    }
  };

  const handleRecordButtonClick = async () => {
    // Prevent starting a new recording while interviewer is speaking
    if (interviewerSpeaking) {
      setError("Please wait for the interviewer to finish speaking.");
      // clear transient UI error after a short while
      setTimeout(() => setError(null), 2500);
      return;
    }

    if (isRecording) {
      const audioBlob = await stopRecording();
      if (audioBlob) {
        handleSubmitAudio(audioBlob);
      } else {
        setError("Recording failed, no audio captured.");
      }
    } else {
      startRecording();
    }
  };

  const formatTime = (seconds: number) => new Date(seconds * 1000).toISOString().substr(14, 5);

  return (
    <div className="flex h-screen bg-gray-900 text-white font-sans">
      {/* Main Content */}
      <main className="flex-1 flex flex-col p-4 gap-4">
        {/* Header */}
        <header className="flex-shrink-0 flex items-center justify-between bg-gray-800/50 p-3 rounded-lg border border-gray-700">
          <h1 className="text-xl font-semibold text-gray-200">AI Interview: <span className="text-blue-400">Candidate</span></h1>
          <div className="flex items-center gap-2 text-red-400 font-mono bg-red-900/50 px-3 py-1 rounded-md">
            <Icon path="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" className="w-5 h-5"/>
            <span>{formatTime(interviewTime)}</span>
          </div>
        </header>

        {/* Video Panes */}
        <div className="flex-1 grid grid-cols-2 gap-4">
          <div className="bg-gray-800 rounded-lg overflow-hidden border border-gray-700">
            <InterviewerVideo initials="IA" isSpeaking={interviewerSpeaking || typingIndicator} />
          </div>
          <div className="bg-gray-800 rounded-lg overflow-hidden border border-gray-700">
            <CandidateCamera isOn={isCameraOn} onToggle={() => setIsCameraOn(prev => !prev)} />
          </div>
        </div>

        {/* Controls */}
        <footer className="flex-shrink-0 bg-gray-800/50 p-3 rounded-lg border border-gray-700 flex items-center justify-between">
          <div className="w-64">
            {(recordingError) && <p className="text-red-500 text-sm">{recordingError}</p>}
            {error && <p className="text-red-500 text-sm">{error}</p>}
          </div>

          <div className="flex flex-col items-center">
            {currentQuestionType !== 'wrapup' ? (
              <button
                onClick={handleRecordButtonClick}
                className={`w-16 h-16 rounded-full flex items-center justify-center transition-all duration-300 transform hover:scale-110
                  ${isRecording ? 'bg-red-500 shadow-lg shadow-red-500/50' : 'bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-500/50'}`}
                disabled={isLoading}
              >
                <Icon path={isRecording ? "M4 4h12v12H4z" : "M7 4a3 3 0 00-3 3v4a3 3 0 003 3h4a3 3 0 003-3V7a3 3 0 00-3-3H7z"} />
              </button>
            ) : (
              <button
                onClick={handleFinishInterview}
                className="bg-green-600 hover:bg-green-500 text-white font-bold py-3 px-8 rounded-full transition duration-300 transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                disabled={isLoading}
              >
                {isLoading ? 'Generating...' : 'Get Feedback'}
              </button>
            )}
             <p className="mt-2 text-xs text-gray-400 tracking-wider">
              {isRecording ? 'Recording...' : isLoading ? 'Processing...' : currentQuestionType !== 'wrapup' ? 'Click to Record' : 'Interview Finished'}
            </p>
          </div>

          <div className="w-64 flex justify-end">
            <button
              onClick={() => setIsCameraOn(prev => !prev)}
              className="bg-gray-700 hover:bg-gray-600 text-gray-300 hover:text-white font-semibold py-2 px-4 rounded-full transition-colors duration-300 mr-2"
              title={isCameraOn ? "Turn Camera Off" : "Turn Camera On"}
            >
              <Icon path={isCameraOn ? "M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm-7 0v8h14V8H5zm0-2h14c1.1 0 2 .9 2 2v8c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2V8c0-1.1.9-2 2-2z" : "M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm-7 0v8h14V8H5zm0-2h14c1.1 0 2 .9 2 2v8c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2V8c0-1.1.9-2 2-2zm-2.71 0L3 7.71V8c0 1.1-.9 2-2 2v8c0 1.1.9 2 2 2h14c.28 0 .54-.06.78-.14l2.21 2.21 1.41-1.41-18.7-18.7L2.29 6z"} className="w-5 h-5"/>
            </button>
            <button 
              onClick={handleFinishInterview}
              className="bg-gray-700 hover:bg-red-600 text-gray-300 hover:text-white font-semibold py-2 px-4 rounded-full transition-colors duration-300"
              disabled={isLoading}
            >
              End Call
            </button>
          </div>
        </footer>
      </main>

      {/* Sidebar with Chat */}
      <aside className="w-96 bg-gray-800 flex flex-col p-4 border-l border-gray-700">
        <h2 className="text-lg font-semibold mb-4 text-gray-300">Conversation</h2>
        <div ref={chatContainerRef} className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
          {conversationHistory.map((message) => (
            <motion.div 
              key={message.id} 
              className={`mb-4 flex flex-col ${message.sender === 'interviewer' ? 'items-start' : 'items-end'}`}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
            >
              <div className={`rounded-lg p-3 max-w-[85%] ${
                message.sender === 'interviewer' ? 'bg-gray-700 text-gray-200 rounded-bl-none' : 'bg-blue-600 text-white rounded-br-none'
              }`}>
                <p className="text-sm">{message.text}</p>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {message.sender === 'interviewer' ? 'Interviewer' : 'You'} at {new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
            </motion.div>
          ))}
          {typingIndicator && (
             <motion.div 
              className="mb-4 flex flex-col items-start"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
            >
              <div className="rounded-lg p-3 bg-gray-700 text-gray-200 rounded-bl-none">
                <div className="typing-indicator">
                  <span></span><span></span><span></span>
                </div>
              </div>
            </motion.div>
          )}
          {isRecording && (
            <div className="w-full h-12 mt-4">
              <canvas ref={waveformCanvasRef} className="w-full h-full" />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};

export default InterviewPage;