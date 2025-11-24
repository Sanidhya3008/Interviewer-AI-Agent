import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createSession } from '../lib/api';
import { useInterview } from '../lib/InterviewContext';

const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { setSessionId } = useInterview();
  const [candidateName, setCandidateName] = useState<string>('Sanidhya'); // Default value
  const [role, setRole] = useState<string>('software_engineer'); // Default value
  const [difficulty, setDifficulty] = useState<string>('medium'); // Default value
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartInterview = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await createSession(role, candidateName, difficulty);
      if (response.ok) {
        setSessionId(response.session_id);
        navigate('/interview');
      } else {
        setError('Failed to create session.');
      }
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-900 text-white p-4">
      <div className="bg-gray-800 p-8 rounded-lg shadow-xl w-full max-w-md">
        <h1 className="text-3xl font-bold text-center mb-6 text-blue-400">Welcome to the AI Interviewer!</h1>
        
        <div className="mb-4">
          <label htmlFor="candidateName" className="block text-sm font-medium text-gray-300 mb-1">Your Name</label>
          <input
            type="text"
            id="candidateName"
            className="w-full p-3 rounded-md bg-gray-700 border border-gray-600 focus:ring-blue-500 focus:border-blue-500 text-white"
            value={candidateName}
            onChange={(e) => setCandidateName(e.target.value)}
            disabled={isLoading}
          />
        </div>

        <div className="mb-4">
          <label htmlFor="role" className="block text-sm font-medium text-gray-300 mb-1">Interview Role</label>
          <select
            id="role"
            className="w-full p-3 rounded-md bg-gray-700 border border-gray-600 focus:ring-blue-500 focus:border-blue-500 text-white"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            disabled={isLoading}
          >
            <option value="software_engineer">Software Engineer</option>
            <option value="sales">Sales</option>
            <option value="retail">Retail</option>
          </select>
        </div>

        <div className="mb-6">
          <label htmlFor="difficulty" className="block text-sm font-medium text-gray-300 mb-1">Difficulty</label>
          <select
            id="difficulty"
            className="w-full p-3 rounded-md bg-gray-700 border border-gray-600 focus:ring-blue-500 focus:border-blue-500 text-white"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            disabled={isLoading}
          >
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </div>

        <button
          onClick={handleStartInterview}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-4 rounded-md transition duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={isLoading}
        >
          {isLoading ? 'Starting Interview...' : 'Start AI Interview'}
        </button>

        {error && <p className="text-red-500 text-center mt-4">{error}</p>}
      </div>
    </div>
  );
};

export default LandingPage;