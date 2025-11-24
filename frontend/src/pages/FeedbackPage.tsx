import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const FeedbackPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const feedback = location.state?.feedback;

  if (!feedback) {
    // If no feedback data, redirect to home or show an error
    navigate('/');
    return null;
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-900 text-white p-4">
      <div className="bg-gray-800 p-8 rounded-lg shadow-xl w-full max-w-2xl">
        <h1 className="text-3xl font-bold text-center mb-6 text-blue-400">Interview Feedback</h1>
        
        <div className="mb-6">
          <h2 className="text-2xl font-semibold text-gray-200 mb-3">Scores</h2>
          <div className="grid grid-cols-2 gap-4">
            {Object.entries(feedback.scores).map(([key, value]) => (
              <div key={key} className="bg-gray-700 p-3 rounded-md flex justify-between items-center">
                <span className="capitalize text-gray-300">{key.replace('_', ' ')}:</span>
                <span className="text-blue-300 font-bold text-lg">{String(value)}/10</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mb-6">
          <h2 className="text-2xl font-semibold text-gray-200 mb-3">Strengths</h2>
          <ul className="list-disc list-inside text-gray-300 bg-gray-700 p-4 rounded-md">
            {feedback.strengths.map((s: string, index: number) => (
              <li key={index} className="mb-1">{s}</li>
            ))}
          </ul>
        </div>

        <div className="mb-6">
          <h2 className="text-2xl font-semibold text-gray-200 mb-3">Weaknesses</h2>
          <ul className="list-disc list-inside text-gray-300 bg-gray-700 p-4 rounded-md">
            {feedback.weaknesses.map((w: string, index: number) => (
              <li key={index} className="mb-1">{w}</li>
            ))}
          </ul>
        </div>

        <div className="mb-6">
          <h2 className="text-2xl font-semibold text-gray-200 mb-3">Practice Plan</h2>
          <ul className="list-disc list-inside text-gray-300 bg-gray-700 p-4 rounded-md">
            {feedback.practice_plan.map((p: string, index: number) => (
              <li key={index} className="mb-1">{p}</li>
            ))}
          </ul>
        </div>

        {feedback.example_rewrite && (
          <div className="mb-6">
            <h2 className="text-2xl font-semibold text-gray-200 mb-3">Example Improved Answer</h2>
            <p className="text-gray-300 bg-gray-700 p-4 rounded-md italic">"{feedback.example_rewrite}"</p>
          </div>
        )}

        <div className="text-center mt-8">
          <button
            onClick={() => navigate('/')}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded-md transition duration-300"
          >
            Start New Interview
          </button>
        </div>
      </div>
    </div>
  );
};

export default FeedbackPage;