import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({plugins:[react()],build:{sourcemap:false,manifest:true,rollupOptions:{input:['index.html','classic.html']}},server:{proxy:{'/api':'http://127.0.0.1:19090'}}});
