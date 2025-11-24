import React, { createContext, useState, useContext, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

// Define the shape of a conversation message
interface Message {
  id: string;
  sender: 'interviewer' | 'candidate';
  text: string;
  timestamp: Date;
  type: 'question' | 'answer' | 'followup' | 'greeting';
}

// Define the shape of the interview state
interface InterviewState {
  sessionId: string | null;
  conversationHistory: Message[];
  interviewerSpeaking: boolean;
  typingIndicator: boolean;
  questionProgression: string[]; // e.g., ["Warmup", "Technical"]
  currentQuestionType: string | null;
  // Add other state variables as needed
}

// Define the shape of the context's functions
interface InterviewContextType {
  state: InterviewState;
  setSessionId: (id: string | null) => void;
  addMessage: (message: Message) => void;
  setInterviewerSpeaking: (speaking: boolean) => void;
  setTypingIndicator: (typing: boolean) => void;
  setCurrentQuestionType: (type: string | null) => void;
  // Add other state updaters as needed
}

// Create the context
const InterviewContext = createContext<InterviewContextType | undefined>(undefined);

// Create a provider component
interface InterviewProviderProps {
  children: ReactNode;
}

export const InterviewProvider: React.FC<InterviewProviderProps> = ({ children }) => {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [conversationHistory, setConversationHistory] = useState<Message[]>([]);
  const [interviewerSpeaking, setInterviewerSpeaking] = useState<boolean>(false);
  const [typingIndicator, setTypingIndicator] = useState<boolean>(false);
  const [questionProgression, setQuestionProgression] = useState<string[]>([]);
  const [currentQuestionType, setCurrentQuestionType] = useState<string | null>(null);

  const addMessage = useCallback((message: Message) => {
    setConversationHistory((prevHistory) => [...prevHistory, message]);
  }, []);

  const value = useMemo(() => {
    const state: InterviewState = {
      sessionId,
      conversationHistory,
      interviewerSpeaking,
      typingIndicator,
      questionProgression,
      currentQuestionType,
    };

    return {
      state,
      setSessionId,
      addMessage,
      setInterviewerSpeaking,
      setTypingIndicator,
      setCurrentQuestionType,
    };
  }, [sessionId, conversationHistory, interviewerSpeaking, typingIndicator, questionProgression, currentQuestionType, addMessage]);


  return (
    <InterviewContext.Provider value={value}>
      {children}
    </InterviewContext.Provider>
  );
};

// Custom hook to use the InterviewContext
export const useInterview = () => {
  const context = useContext(InterviewContext);
  if (context === undefined) {
    throw new Error('useInterview must be used within an InterviewProvider');
  }
  return context;
};
