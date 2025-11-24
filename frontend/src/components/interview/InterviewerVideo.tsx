import React from 'react';

interface InterviewerVideoProps {
  initials: string;
  isSpeaking: boolean;
}

const InterviewerVideo: React.FC<InterviewerVideoProps> = ({ initials, isSpeaking }) => {
  return (
    <div className="w-full h-full flex items-center justify-center bg-gray-800 relative">
      <div className={`
        relative flex items-center justify-center w-36 h-36 rounded-full bg-gray-700 
        text-white text-5xl font-light transition-all duration-300
        ${isSpeaking ? 'shadow-2xl shadow-blue-500/50' : ''}
      `}>
        {/* Speaking indicator rings */}
        <div className={`
          absolute inset-0 rounded-full border-2 border-blue-500/50 transition-all duration-300
          ${isSpeaking ? 'scale-110 opacity-100' : 'scale-100 opacity-0'}
        `}></div>
        <div className={`
          absolute inset-0 rounded-full border-2 border-blue-500/30 transition-all duration-500
          ${isSpeaking ? 'scale-125 opacity-100' : 'scale-100 opacity-0'}
        `}></div>
        
        <span className="z-10">{initials}</span>
      </div>
      <p className="absolute bottom-4 left-4 bg-black/40 text-white/80 px-3 py-1 rounded-md text-sm">Interviewer AI</p>
    </div>
  );
};

export default InterviewerVideo;

