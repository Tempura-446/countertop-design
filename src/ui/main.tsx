import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startUp } from './store';
import './app.css';

createRoot(document.getElementById('root')!).render(<App />);
void startUp();
