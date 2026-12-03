import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import ChangelogApp from './app';

const root = document.getElementById('root');
if (root) {
	createRoot(root).render(
		<StrictMode>
			<ChangelogApp />
		</StrictMode>,
	);
}
