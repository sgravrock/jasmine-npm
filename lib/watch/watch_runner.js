const path = require('node:path');
const {JasmineCluster} = require('../cluster');
const RunnerBase = require('../runner_base');

class WatchRunner extends RunnerBase {
  // Cluster is used as a convenient way to spawn child processes and set up
  // IPC. There is at most one worker at a time, used for initial dependency
  // graph discovery or to run a set of spec files.
  #cluster;
  #config;

  constructor(options) {
    super(options);
    this.#cluster = options.cluster || new JasmineCluster();
  }

  async start() {
    console.log('in start');
    const workerPath = path.join(__dirname, '../../bin/watch-worker.js');
    this.#cluster.setupPrimary({exec: workerPath});
    // TODO: handle early worker exit
    // see "fails if the worker exits before the suite is finished" in parallel_runner_spec.js

    await this.#discoverDependencies();
  }

  stop() {
    // TODO
  }

  loadConfig(config) {
    this.#config = config;
    return super.loadConfig(config);
  }

  async #discoverDependencies() {
    if (!this.#config) {
      throw new Error(
        'No configuration present. Call loadConfig or loadConfigFile first.');
    }
    console.log('in #discoverDependencies');
    const deps = await discoverDependencies(this.#config, this.#cluster.fork());
    console.log(deps);
    // TODO more
  }
}

// Uses worker to discover dependencies, then shuts worker down.
// Returns a promise resolving to the dependency graph.
function discoverDependencies(configuration, worker) {
  const failurePromise = new Promise(function(resolve, reject) {
    worker.on('unexpectedExit', function() {
      reject(new Error(
        'Unexpected worker exit while building dependency graph'));
    });

    // TODO: need to (somehow) handle uncaughtException and unhandledRejection

    worker.on('fatalError', function(err) {
      // TODO tests for this
      reject(new Error('Fatal error while building dependency graph',
        {cause: err}));
    });
  });

  console.log("calling worker.configure");
  const successPromise = worker.configure(configuration)
    .then(function() {
      console.log('configure resolved');
      return new Promise(function(resolve) {
        worker.onMessage(function (msg) {
          if (msg.type === 'fullDependencyGraph') {
            resolve(msg.data);
          }
        });

        console.log('sending findDependencies');
        worker.send({type: 'findDependencies'});
      });
    });

  return Promise.race([successPromise, failurePromise])
    .finally(function() {
      worker.disconnect();
    });
}

module.exports = {WatchRunner, discoverDependencies};
