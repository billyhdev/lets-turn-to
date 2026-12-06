import { createRoot } from 'react-dom/client';
import '@fontsource/noto-serif/400.css';
import '@fontsource/noto-serif-kr/400.css';
import '@fontsource/noto-sans-kr/500.css';
import './styles.css';
import { Output } from './Output';

createRoot(document.getElementById('root')!).render(<Output />);
