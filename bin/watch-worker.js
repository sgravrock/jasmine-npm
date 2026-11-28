const cluster = require('node:cluster');
const WatchWorker = require('../lib/watch/watch_worker');
const Loader = require('../lib/loader');

new WatchWorker({
  loader: new Loader(),
  process,
  clusterWorker: cluster.worker
});
