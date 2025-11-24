import React, { useRef, useEffect } from 'react';
import Icon from '../ui/Icon';

interface CandidateCameraProps {
  isOn: boolean;
  onToggle: () => void;
}

const CandidateCamera: React.FC<CandidateCameraProps> = ({ isOn, onToggle }) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;

    const enableStream = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        console.error("Error accessing camera:", err);
      }
    };

    const disableStream = () => {
      if (videoRef.current && videoRef.current.srcObject) {
        (videoRef.current.srcObject as MediaStream).getTracks().forEach(track => track.stop());
        videoRef.current.srcObject = null;
      }
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };

    if (isOn) enableStream();
    else disableStream();

    return () => disableStream();
  }, [isOn]);

  return (
    <div className="w-full h-full bg-gray-800 rounded-lg shadow-lg overflow-hidden relative flex items-center justify-center">
      {/* Camera On or Off Display */}
      {isOn ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-gray-300 animate-fade-in">
          <div className="w-28 h-28 rounded-full bg-gray-700/60 backdrop-blur-md flex items-center justify-center shadow-[0_0_18px_rgba(0,0,0,0.45)] border border-gray-600 mb-4">
            <Icon
              path="M5 8a4 4 0 118 0 4 4 0 01-8 0zm11.553-.553L17 7.118v9.764l-.447-.329L13 14v-4l3.553-2.553zM4 14a6 6 0 0112 0v2H4v-2z"
              className="w-12 h-12 text-gray-400"
            />
          </div>
          <p className="text-lg font-semibold tracking-wide text-gray-200">Camera Off</p>
          <p className="text-xs text-gray-500 mt-1">Click the camera button to turn it back on</p>
        </div>
      )}

      {/* "You" Label */}
      <div className="absolute bottom-2 left-2 bg-gray-700/80 text-white px-3 py-1 rounded-md text-sm">
        You
      </div>

      {/* Camera Toggle Button */}
      <button
        onClick={onToggle}
        className="absolute bottom-2 right-2 p-2 rounded-full bg-gray-700/80 hover:bg-gray-600 transition-all duration-200 shadow-md"
        title={isOn ? "Turn Camera Off" : "Turn Camera On"}
      >
        <Icon
          path={
            isOn
              ? "M15 10l4.553-4.553A1 1 0 0121 6.118v11.764a1 1 0 01-1.447.894L15 14v-4zM4 6h8a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V8a2 2 0 012-2z"
              : "M4 6h8a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V8a2 2 0 012-2zm14.553.553L3.106 21 1.692 19.586 18 3.278l.553.553A1 1 0 0120 4.414v3.514a1 1 0 01-.553.845z"
          }
          className="w-6 h-6 text-white"
        />
      </button>
    </div>
  );
};

export default CandidateCamera;

/* Optional Animation */
const style = document.createElement("style");
style.innerHTML = `
@keyframes fade-in {
  from { opacity: 0; transform: scale(0.95); }
  to { opacity: 1; transform: scale(1); }
}
.animate-fade-in {
  animation: fade-in .35s ease-out;
}
`;
document.head.appendChild(style);