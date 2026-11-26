const cluster = require('node:cluster');
const path = require('node:path');
const RunnerBase = require('../runner_base');

class WatchRunner extends RunnerBase {
  // Cluster is used as a convenient way to spawn child processes and set up
  // IPC. There is at most one worker at a time, used for initial dependency
  // graph discovery or to run a set of spec files.
  #cluster;
  #currentWorker;

  constructor(options) {
    super(options);
    this.#cluster = options.cluster || cluster;
  }

  start() {
    const workerPath = path.join(__dirname, '../../bin/watch-worker.js');
    this.#cluster.configurePrimary({exec: workerPath});
    this.#currentWorker = this.#cluster.fork();

    // TODO: handle early worker exit
    // see "fails if the worker exits before the suite is finished" in parallel_runner_spec.js
    // This will keep
    // this.#watcher.subscribe(process.cwd(), (err, events) => {
    //
    // });
  }

  stop() {

  }
}

module.exports = WatchRunner;
