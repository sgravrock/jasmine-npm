const path = require('node:path');
const {JasmineCluster} = require('../cluster');
const RunnerBase = require('../runner_base');

class WatchRunner extends RunnerBase {
  // Cluster is used as a convenient way to spawn child processes and set up
  // IPC. There is at most one worker at a time, used for initial dependency
  // graph discovery or to run a set of spec files.
  #cluster;

  constructor(options) {
    super(options);
    this.#cluster = options.cluster || new JasmineCluster();
  }

  async start(configuration) {
    const workerPath = path.join(__dirname, '../../bin/watch-worker.js');
    this.#cluster.setupPrimary({exec: workerPath});
    // TODO: handle early worker exit
    // see "fails if the worker exits before the suite is finished" in parallel_runner_spec.js

    const deps = await this.#discoverDependencies(configuration);
    console.log(deps);
  }

  stop() {
    // TODO
  }

  #discoverDependencies(configuration) {
    return discoverDependencies(configuration, this.#cluster.fork());
  }
}

// Uses worker to discover dependencies, then shuts worker down.
// Returns a promise resolving to the dependency graph.
function discoverDependencies(configuration, worker) {
  return oneShot(worker, async function() {
    await worker.configure(configuration);

    const promise = new Promise(function (resolve) {
      worker.onMessage(function (msg) {
        if (msg.type === 'fullDependencyGraph') {
          resolve(msg.data);
        }
      });
    });

    worker.send({type: 'findDependencies'});
    return promise;
  });
}

// Runs fn, then shuts the worker down. Returns a promise that's rejected if
// the worker unexpectedly exits, or resolved to the same value that the
// promise returned from fn resolves to.
function oneShot(worker, fn) {
  const failurePromise = new Promise(function(resolve, reject) {
    worker.on('unexpectedExit', function() {
      reject(new Error(
        'Unexpected worker exit while building dependency graph'));
    });
  });

  return Promise.race([fn(), failurePromise])
    .finally(function() {
      worker.disconnect();
    });
}

module.exports = {WatchRunner, discoverDependencies};
