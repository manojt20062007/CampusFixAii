import fs from 'fs';
import path from 'path';
import { predictWithModel, TrainingSample, trainTextModel } from './textClassifier';

const dataPath = path.resolve(__dirname, 'trainingData.json');
const outPath = path.resolve(__dirname, 'model.json');

const samples = JSON.parse(fs.readFileSync(dataPath, 'utf8')) as TrainingSample[];
const model = trainTextModel(samples, '1.0.0');

// Quick training-set sanity accuracy check
let catCorrect = 0;
let priCorrect = 0;
for (const s of samples) {
  const pred = predictWithModel(model, s.text);
  if (pred.category === s.category) catCorrect++;
  if (pred.priority === s.priority) priCorrect++;
}

fs.writeFileSync(outPath, JSON.stringify(model), 'utf8');
console.log(
  `[train-ml] Saved model (${samples.length} samples, ${model.category_model.vocab.length} vocab tokens) -> ${outPath}`
);
console.log(
  `[train-ml] Category fit: ${((catCorrect / samples.length) * 100).toFixed(1)}% | Priority fit: ${(
    (priCorrect / samples.length) *
    100
  ).toFixed(1)}%`
);
