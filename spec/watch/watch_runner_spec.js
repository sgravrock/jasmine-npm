const path = require('node:path');
const EventEmitter = require('node:events');
const {WatchRunner, discoverDependencies} = require('../../lib/watch/watch_runner');
const {sharedRunnerBehaviors} = require('../shared_runner_behaviors');

fdescribe('watch runner', function() {
  beforeEach(function () {
    this.cluster = jasmine.createSpyObj(
      'cluster',
      ['configurePrimary', 'fork'],
    );
    this.cluster.fork.and.callFake(() => {
      this.worker = new MockWorker();
      return this.worker;
    });
  });

  describe('WatchRunner', function() {
    beforeEach(function () {
      this.testJasmine = new WatchRunner({ cluster: this.cluster });
    });

    sharedRunnerBehaviors(function (options) {
      return new WatchRunner(options);
    });

    describe('#start', function () {
      it('gets the dependency graph from a worker', async function () {
        const config = {some: 'configuration'};
        this.testJasmine.start(config);

        expect(this.cluster.configurePrimary).toHaveBeenCalledWith({
          exec: path.join(__dirname, '../../bin/watch-worker.js')
        });
        expect(this.cluster.fork).toHaveBeenCalled();
        expect(this.worker.configure).toHaveBeenCalledWith(config);

        this.worker.resolveConfigure();
        await null;
        expect(this.worker.send)
          .toHaveBeenCalledWith({type: 'findDependencies'});
      });
    });
  });

  describe('discoverDependencies', function () {
    it('gets the dependency graph from a worker, then stops the worker', async function() {
      this.cluster.fork();
      const config = {some: 'configuration'};
      const promise = discoverDependencies(config, this.worker);
      expect(this.worker.configure).toHaveBeenCalledWith(config);
      expect(this.worker.send).not.toHaveBeenCalled();

      this.worker.resolveConfigure();
      await fastPoll(() => this.worker.send.calls.any());
      expect(this.worker.send)
        .toHaveBeenCalledWith({type: 'findDependencies'});
      expect(this.worker.onMessage).toHaveBeenCalledTimes(1);
      expect(this.worker.disconnect).not.toHaveBeenCalled();

      const graph = {a: ['b'], c: ['d', 'e']};
      this.worker.onMessage.calls.argsFor(0)[0]({
        type: 'fullDependencyGraph',
        data: graph,
      });
      const result = await promise;

      expect(result).toEqual(graph);
      expect(this.worker.disconnect).toHaveBeenCalled();
    });

    it('rejects the returned promise if the worker exits unexpectedly', async function() {
      this.cluster.fork();
      const promise = discoverDependencies({}, this.worker);
      this.worker.emit('unexpectedExit');
      await expectAsync(promise).toBeRejectedWithError(
        'Unexpected worker exit while building dependency graph');
      expect(this.worker.disconnect).toHaveBeenCalled();
    });
  });

  // TODO: do cluster and worker the same way
  // TODO: or maybe a partial mock of JasmineWorker would be better
  class MockWorker extends EventEmitter {
    constructor() {
      super();

      for (const m of ['configure', 'disconnect', 'onMessage', 'send']) {
        this[m] = jasmine.createSpy(`worker.${m}`);
      }

      this.configure.and.callFake(() => {
        return new Promise(resolve => {
          this.resolveConfigure = resolve;
        });
      });
    }
  }

  // TODO: de-duplicate poll helpers
  function fastPoll(predicate) {
    return new Promise(function(resolve, reject) {
      const deadline = new Date().getTime() + 100;
      tick();

      function tick() {
        if (predicate()) {
          resolve();
        } else if (new Date().getTime() > deadline) {
          reject(new Error('deadline expired'));;
        } else {
          setTimeout(tick);
        }
      }
    });
  }
});
