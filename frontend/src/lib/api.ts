const API_BASE_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';

interface SessionResponse {
  ok: boolean;
  session_id: string;
  session: any;
}

interface QuestionResponse {
  ok: boolean;
  result: {
    question: string;
    type: string;
    tts_audio?: string; // Path to server-side audio file
  };
}

export interface SubmitAnswerResponse {
  ok: boolean;
  result: {
    action: 'ask_followup' | 'move_on';
    follow_up?: string;
    reason?: string;
    next?: QuestionResponse['result'];
    tts_audio?: string;
    transcript?: string; // The transcribed text from the user's audio
  };
}

interface FinishSessionResponse {
  ok: boolean;
  feedback: any;
}

// Helper function to get file extension from MIME type
const getExtensionFromMimeType = (mimeType: string): string => {
  switch (mimeType) {
    case 'audio/webm': return 'webm';
    case 'audio/ogg': return 'ogg';
    case 'audio/wav': return 'wav';
    case 'audio/mp4':
    case 'audio/aac': return 'm4a';
    case 'audio/mpeg': return 'mp3';
    default: return 'bin'; // Fallback for unknown types
  }
};

export const createSession = async (role: string, candidate_name: string, difficulty: string = 'medium'): Promise<SessionResponse> => {
  const formData = new FormData();
  formData.append('role', role);
  formData.append('candidate_name', candidate_name);
  formData.append('difficulty', difficulty);

  const response = await fetch(`${API_BASE_URL}/create_session`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`Error creating session: ${response.statusText}`);
  }
  return response.json();
};

export const getNextQuestion = async (sessionId: string, tts: boolean = false): Promise<QuestionResponse> => {
  const formData = new FormData();
  formData.append('session_id', sessionId);
  formData.append('tts', String(tts));

  const response = await fetch(`${API_BASE_URL}/next_question`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`Error getting next question: ${response.statusText}`);
  }
  return response.json();
};

export const submitAnswer = async (sessionId: string, transcript: string, tts: boolean = false): Promise<SubmitAnswerResponse> => {
  const formData = new FormData();
  formData.append('session_id', sessionId);
  formData.append('transcript', transcript);
  formData.append('tts', String(tts));

  const response = await fetch(`${API_BASE_URL}/submit_answer`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`Error submitting answer: ${response.statusText}`);
  }
  return response.json();
};

export const submitAudio = async (sessionId: string, audioBlob: Blob, sttModel: string = 'tiny', tts: boolean = false): Promise<SubmitAnswerResponse> => {
  const formData = new FormData();
  formData.append('session_id', sessionId);
  
  const fileExtension = getExtensionFromMimeType(audioBlob.type);
  formData.append('file', audioBlob, `audio.${fileExtension}`);
  
  formData.append('stt_model', sttModel);
  formData.append('tts', String(tts));

  const response = await fetch(`${API_BASE_URL}/submit_audio`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Error submitting audio: ${response.statusText} - ${errorBody}`);
  }
  return response.json();
};


export const finishSession = async (sessionId: string): Promise<FinishSessionResponse> => {
  const formData = new FormData();
  formData.append('session_id', sessionId);

  const response = await fetch(`${API_BASE_URL}/finish_session`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`Error finishing session: ${response.statusText}`);
  }
  return response.json();
};

export const getAudioFile = (path: string): string => {
  // Assuming the path returned by the backend is relative to the base URL
  // and the /download_audio endpoint serves it.
  return `${API_BASE_URL}/download_audio?path=${encodeURIComponent(path)}`;
};
