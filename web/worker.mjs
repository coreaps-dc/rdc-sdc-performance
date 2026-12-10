import app from './.open-next/worker.js';
import { withPreviewAccess } from './lib/preview-access.mjs';

const worker = {
  fetch(request, env, ctx) {
    return withPreviewAccess(request, env, () => app.fetch(request, env, ctx));
  },
};

export default worker;
