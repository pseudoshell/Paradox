import 'server-only';

import { runEventRepository } from '@/lib/runs/repository.server';
import { ResearchRunWorker } from './worker';

export { ResearchRunWorker, ResearchWorkerContractError } from './worker';

export const researchRunWorker = new ResearchRunWorker(runEventRepository);
