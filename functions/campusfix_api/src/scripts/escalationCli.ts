import { LocalFileDataStore } from '../adapters/localStore';
import { runEscalationCheck } from '../escalation';

const store = new LocalFileDataStore();
const summary = runEscalationCheck(store);
console.log('[run-escalation]', JSON.stringify(summary, null, 2));
