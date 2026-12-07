const JOB_TYPE_LABELS = {
  standard: 'Single Core',
  multicore: 'Multicore',
  array: 'Array'
};

const CAVEAT = 'This is the maximum cost estimate. Actual cost may be lower dependent on runtime.';

const buildRows = ({
  total,
  jobType,
  clusterLabel,
  partitionName,
  runtime,
  cores,
  memory,
  hasGPU,
  gpus,
  arrayJobCount,
  totalMinutes
}) => {
  const rows = [
    ['Job type', JOB_TYPE_LABELS[jobType] ?? jobType],
    ['Cluster', clusterLabel],
    ['Partition', partitionName],
    ['Runtime', runtime],
    ['Cores', String(cores)],
    ['Memory', `${memory} GB`]
  ];
  if (hasGPU) rows.push(['GPUs', String(gpus)]);
  if (jobType === 'array') rows.push(['Array jobs', String(arrayJobCount)]);
  rows.push(['Total minutes', totalMinutes.toFixed(2)]);
  if (jobType === 'array') rows.push(['Cost per job', `$${(total / arrayJobCount).toFixed(6)}`]);
  return rows;
};

/**
 * Format the calculated cost and its breakdown for sharing.
 * Pure: all values are passed in (already clamped/formatted by the caller).
 * `format` is 'text' or 'markdown'.
 */
export const formatCostSummary = ({ format, url, ...job }) => {
  const rows = buildRows(job);
  const cost = `$${job.total.toFixed(2)}`;

  if (format === 'text') {
    return [
      `Estimated job cost: ${cost}`,
      ...rows.map(([label, value]) => `${label}: ${value}`),
      '',
      CAVEAT,
      `Calculator: ${url}`
    ].join('\n');
  }

  if (format === 'markdown') {
    return [
      `### Estimated Job Cost: ${cost}`,
      '',
      '| Item | Value |',
      '| --- | --- |',
      ...rows.map(([label, value]) => `| ${label} | ${value} |`),
      '',
      `_${CAVEAT}_`,
      '',
      `[Open in the calculator](${url})`
    ].join('\n');
  }

  throw new Error(`Unknown summary format: ${format}`);
};
