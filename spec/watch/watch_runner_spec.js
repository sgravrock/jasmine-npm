const path = require('node:path');
const EventEmitter = require('node:events');
const {WatchRunner, discoverDependencies} = require('../../lib/watch/watch_runner');
const {sharedRunnerBehaviors} = require('../shared_runner_behaviors');

describe('watch runner', function() {
  beforeEach(function() {
    this.cluster = jasmine.createSpyObj(
      'cluster',
      ['setupPrimary', 'fork'],
    );
    this.cluster.fork.and.callFake(() => {
      this.worker = new MockWorker();
      return this.worker;
    });
  });

  describe('WatchRunner', function() {
    beforeEach(function () {
      this.loader = jasmine.createSpyObj('loader', ['load']);
      this.testJasmine = new WatchRunner({
        cluster: this.cluster,
        loader: this.loader,
      });
    });

    sharedRunnerBehaviors(function (options) {
      return new WatchRunner(options);
    });

    describe('#start', function () {
      it('uses a previously loaded configuration', async function() {
        const config = {some: 'configuration'};
        this.loader.load.withArgs(jasmine.stringMatching('some\/path$'))
          .and.returnValue(Promise.resolve(config));

        await this.testJasmine.loadConfigFile('some/path');
        this.testJasmine.start().catch(fail);

        expect(this.worker.configure).toHaveBeenCalledWith(config);
      });

      it("rejects if the configuration wasn't loaded", async function() {
        const promise = this.testJasmine.start();
        await expectAsync(promise).toBeRejectedWithError(
          'No configuration present. Call loadConfig or loadConfigFile first.'
        );
      });

      it('gets the dependency graph from a worker', async function () {
        await this.testJasmine.loadConfig({
          spec_dir: 'spec/fixtures/example/spec',
          spec_files: ['**/*Spec.js'],
          helpers: ['helpers/**/*.js']
        });
        this.testJasmine.start().catch(fail);

        expect(this.cluster.setupPrimary).toHaveBeenCalledWith({
          exec: path.join(__dirname, '../../bin/watch-worker.js')
        });
        await fastPoll(() => this.cluster.fork.calls.any());
        expect(this.cluster.fork).toHaveBeenCalledBefore(this.worker.configure);

        this.worker.resolveConfigure();
        await fastPoll(() => this.worker.send.calls.any());
        const base = path.resolve('spec/fixtures/example/spec');
        expect(this.worker.send).toHaveBeenCalledWith({
          type: 'findDependencies',
          roots: [
            path.join(base, 'jasmine_examples/FooSpec.js'),
            path.join(base, 'helpers/jasmine_examples/SpecHelper.js'),
          ]
        });
      });
    });
  });

  describe('discoverDependencies', function () {
    it('gets the dependency graph from a worker, then stops the worker', async function() {
      this.cluster.fork();
      const config = {some: 'configuration'};
      const roots = ['a.js', 'b.js'];
      const promise = discoverDependencies(config, roots, this.worker);
      expect(this.worker.configure).toHaveBeenCalledWith(config);
      expect(this.worker.send).not.toHaveBeenCalled();

      this.worker.send.calls.reset();
      this.worker.resolveConfigure();
      await fastPoll(() => this.worker.send.calls.any());
      expect(this.worker.send).toHaveBeenCalledWith({
        type: 'findDependencies',
        roots
      });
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
      const promise = discoverDependencies({}, [], this.worker);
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
