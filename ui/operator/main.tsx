import { createRoot } from 'react-dom/client';
import '@fontsource/noto-sans-kr/400.css';
import './styles.css';
import { App } from './App';
import { startAudioBridge } from './audio';

startAudioBridge();
createRoot(document.getElementById('root')!).render(<App />);
