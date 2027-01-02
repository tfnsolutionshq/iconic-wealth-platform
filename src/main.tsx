import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './styles/index.css';
import { reloadOnStalePage } from './app/reloadOnStalePage';

reloadOnStalePage();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
