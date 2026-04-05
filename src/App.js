import React from 'react';
import { BrowserRouter as Router, Routes, Route, Link } from 'react-router-dom';
import Dashboard from './Dashboard';
import Analysis from './Analysis';
import Report from './Report';

export default function App() {
  return (
    <Router>
      <div className="min-h-screen bg-gray-50">
        <nav className="bg-white shadow-md p-4 flex gap-6 font-bold">
          <Link to="/" className="text-blue-600 hover:text-blue-800">1. Dashboard</Link>
          <Link to="/analysis" className="text-blue-600 hover:text-blue-800">2. Analysis</Link>
          <Link to="/report" className="text-blue-600 hover:text-blue-800">3. Report</Link>
        </nav>
        <div className="p-8">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/analysis" element={<Analysis />} />
            <Route path="/report" element={<Report />} />
          </Routes>
        </div>
      </div>
    </Router>
  );
}