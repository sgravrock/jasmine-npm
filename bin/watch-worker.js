const cluster = require('node:cluster');
const Loader = require('../lib/loader');
const WatchWorker = require("../lib/watch/watch_worker");

new WatchWorker({
  loader: new Loader(),
  process,
  clusterWorker: cluster.worker
});
