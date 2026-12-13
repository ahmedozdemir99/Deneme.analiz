import { createRoot } from 'react-dom/client';
import { ExamScanDialog } from '../src/components/ExamScanDialog';
import '../src/index.css';
createRoot(document.getElementById('root')!).render(<ExamScanDialog open onClose={() => {}} />);
