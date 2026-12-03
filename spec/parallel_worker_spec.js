const EventEmitter = require('node:events');
const ParallelWorker = require('../lib/parallel_worker');
const {
  sharedWorkerBehaviors,
  dispatchRepoterEvent,
  waitForEnvPromise,
  dummyCore,
  stubProcess,
  poll
} = require("./shared_worker_behaviors");

describe('ParallelWorker', function() {
  beforeEach(function() {
    this.clusterWorker = new EventEmitter();
    this.clusterWorker.send = jasmine.createSpy('clusterWorker.send');
    this.clusterWorker.isConnected = jasmine.createSpy(
      'clusterWorker.isConnected'
    ).and.returnValue(true);
  });

  describe('When a configure event is received', function() {
    it('applies a spec filter if specified', async function() {
      const env = jasmine.createSpyObj('env', [
        'addReporter', 'setParallelLoadingState'
      ]);
      let envConfig = {};
      env.configure = function(config) {
        envConfig = {
          ...envConfig,
          ...config
        };
      };
      const loader = {
        load() {
          return Promise.resolve(dummyCore(env));
        }
      };
      new ParallelWorker({
        loader,
        clusterWorker: this.clusterWorker,
        process: stubProcess()
      });

      this.clusterWorker.emit('message', {
        type: 'configure',
        configuration: {
          filter: '^foo',
        }
      });
      await new Promise(res => setTimeout(res));

      expect(envConfig.specFilter).toEqual(jasmine.any(Function));
      expect(envConfig.specFilter({getFullName: () => 'foobar'})).toEqual(true);
      expect(envConfig.specFilter({getFullName: () => ' foo'})).toEqual(false);
    });

    it('loads helper files', async function() {
      const loader = jasmine.createSpyObj('loader', ['load']);
      const core = dummyCore();
      const helperPromises = [], resolveHelperPromises = [];

      for (let i = 0; i < 2; i++) {
        helperPromises[i] = new Promise(function(resolve) {
          resolveHelperPromises[i] = resolve;
        });
      }

      loader.load.withArgs('jasmine-core')
        .and.returnValue(Promise.resolve(core));
      loader.load.withArgs('/some/dir/helper0.js')
        .and.returnValue(helperPromises[0]);
      loader.load.withArgs('/some/dir/helper1.js')
        .and.returnValue(helperPromises[1]);
      new ParallelWorker({
        loader,
        clusterWorker: this.clusterWorker,
        process: stubProcess()
      });

      this.clusterWorker.emit('message', {
        type: 'configure',
        configuration: {
          helpers: [
            '/some/dir/helper0.js',
            '/some/dir/helper1.js',
          ]
        }
      });

      await poll(() => loader.load.calls.count() === 2);
      expect(loader.load).toHaveBeenCalledWith('/some/dir/helper0.js');

      resolveHelperPromises[0]();
      await poll(() => loader.load.calls.count() === 3);
      expect(loader.load).toHaveBeenCalledWith('/some/dir/helper1.js');
      expect(this.clusterWorker.send).not.toHaveBeenCalledWith({type: 'booted'});

      this.clusterWorker.send.calls.reset();
      resolveHelperPromises[1]();
      await poll(() => this.clusterWorker.send.calls.any());
      expect(this.clusterWorker.send).toHaveBeenCalledWith({type: 'booted'});
    });

    it('loads requires before helpers', async function() {
      const loader = jasmine.createSpyObj('loader', ['load']);
      const core = dummyCore();
      const requirePromises = [], resolveRequirePromises = [];

      for (let i = 0; i < 2; i++) {
        requirePromises[i] = new Promise(function(resolve) {
          resolveRequirePromises[i] = resolve;
        });
      }

      loader.load.withArgs('jasmine-core')
        .and.returnValue(Promise.resolve(core));
      loader.load.withArgs('/some/dir/require0.js')
        .and.returnValue(requirePromises[0]);
      loader.load.withArgs('/some/dir/require1.js')
        .and.returnValue(requirePromises[1]);
      loader.load.withArgs('/some/dir/helper.js')
        .and.returnValue(new Promise(() => {}));

      new ParallelWorker({
        loader,
        clusterWorker: this.clusterWorker,
        process: stubProcess()
      });

      this.clusterWorker.emit('message', {
        type: 'configure',
        configuration: {
          helpers: [
            '/some/dir/helper.js',
          ],
          requires: [
            '/some/dir/require0.js',
            '/some/dir/require1.js',
          ]
        }
      });
      await poll(() => loader.load.calls.count() === 2);

      expect(loader.load).toHaveBeenCalledWith('/some/dir/require0.js');
      resolveRequirePromises[0]();
      await poll(() => loader.load.calls.count() === 3);
      expect(loader.load).toHaveBeenCalledWith('/some/dir/require1.js');
      expect(loader.load).not.toHaveBeenCalledWith('/some/dir/helper.js');

      resolveRequirePromises[1]();
      await poll(() => loader.load.calls.count() === 4);
      expect(loader.load).toHaveBeenCalledWith('/some/dir/helper.js');
    });
  });

  describe('When a runSpecFile message is received', function() {
    beforeEach(async function() {
      this.loader = jasmine.createSpyObj('loader', ['load']);
      this.env = jasmine.createSpyObj(
        'env', ['execute', 'parallelReset', 'addReporter', 'setParallelLoadingState']
      );
      this.core = dummyCore(this.env);
      this.loader.load.withArgs('jasmine-core')
        .and.returnValue(Promise.resolve(this.core));
      this.jasmineWorker = new ParallelWorker({
        loader: this.loader,
        clusterWorker: this.clusterWorker,
        process: stubProcess()
      });

      this.configure = async () => {
        this.clusterWorker.emit('message', {
          type: 'configure',
          configuration: {
            helpers: [],
          }
        });
        await waitForEnvPromise(this.jasmineWorker);
        this.loader.load.calls.reset();
      };
    });

    it('waits for configuration to finish', async function() {
      let resolveLoader;
      await this.configure();

      this.loader.load.withArgs('aSpec.js').and.returnValue(
        new Promise(resolve => {
            resolveLoader = resolve;
          }
        ));
      this.env.execute.and.returnValue(new Promise(() => {}));
      this.clusterWorker.emit('message', {
        type: 'runSpecFile',
        filePath: 'aSpec.js'
      });
      await Promise.resolve();
      expect(this.env.execute).not.toHaveBeenCalled();

      resolveLoader();
      await Promise.resolve();
      await Promise.resolve();
      expect(this.env.execute).toHaveBeenCalledWith();
    });

    it('loads and runs the spec file', async function() {
      this.loader.load.withArgs('jasmine-core')
        .and.returnValue(Promise.resolve(dummyCore(this.env)));
      await this.configure();

      this.loader.load.withArgs('aSpec.js').and.returnValue(Promise.resolve());
      this.env.execute.and.returnValue(new Promise(() => {}));
      this.clusterWorker.emit('message', {type: 'runSpecFile', filePath: 'aSpec.js'});
      await new Promise(resolve => setTimeout(resolve));
      expect(this.loader.load).toHaveBeenCalledWith('aSpec.js');
      expect(this.env.execute).toHaveBeenCalledWith();
    });

    describe('When the spec file fails to load', function() {
      it('reports the failure', async function() {
        this.loader.load.withArgs('jasmine-core')
          .and.returnValue(Promise.resolve(dummyCore(this.env)));
        await this.configure();

        const error = new Error('nope');
        this.loader.load.withArgs('aSpec.js')
          .and.returnValue(Promise.reject(error));

        this.clusterWorker.emit('message', {type: 'runSpecFile', filePath: 'aSpec.js'});
        await Promise.resolve();
        await Promise.resolve();

        expect(this.clusterWorker.send).toHaveBeenCalledWith(
          {
            type: 'specFileLoadError',
            filePath: 'aSpec.js',
            error: {
              message: error.message,
              stack: error.stack
            },
          }
        );
        expect(this.env.execute).not.toHaveBeenCalled();
      });
    });

    it('resets state from previous spec files', async function() {
      this.loader.load.withArgs('jasmine-core')
        .and.returnValue(Promise.resolve(dummyCore(this.env)));
      await this.configure();

      this.loader.load.and.returnValue(Promise.resolve());
      let resolveExecute;
      this.env.execute.and.callFake(function() {
        return new Promise(function(res) {
          resolveExecute = res;
        });
      });
      let doneCalls = 0;
      this.clusterWorker.send.and.callFake(function(event) {
        if (event.type === 'specFileDone') {
          doneCalls++;
        }
      });
      this.jasmineWorker.runSpecFile('aSpec.js');
      await poll(() => !!resolveExecute);
      dispatchRepoterEvent(this.env, 'jasmineDone', {});
      resolveExecute();
      await poll(() => doneCalls === 1);
      this.env.parallelReset.calls.reset();
      resolveExecute = null;
      this.jasmineWorker.runSpecFile('bSpec.js');
      await poll(() => !!resolveExecute);

      expect(this.env.parallelReset).toHaveBeenCalled();
    });

    it('reports completion', async function() {
      this.loader.load.withArgs('jasmine-core')
        .and.returnValue(Promise.resolve(dummyCore(this.env)));
      await this.configure();
      this.loader.load.withArgs('aSpec.js').and.returnValue(Promise.resolve());

      let resolveExecute;
      this.env.execute
        .and.returnValue(new Promise(res => resolveExecute = res));
      this.clusterWorker.emit('message', {type: 'runSpecFile', filePath: 'aSpec.js'});

      await Promise.resolve();
      expect(this.clusterWorker.send).not.toHaveBeenCalledWith(
        {type: 'specFileDone'}
      );

      dispatchRepoterEvent(this.env, 'jasmineDone', {
        overallStatus: 'incomplete',
        incompleteCode: 'focused',
        incompleteReason: 'fit',
        order: 'should be ignored',
        failedExpectations: ['failed expectations'],
        deprecationWarnings: ['deprecations'],
      });
      resolveExecute();
      await Promise.resolve();
      await Promise.resolve();
      expect(this.clusterWorker.send).toHaveBeenCalledWith({
        type: 'specFileDone',
        overallStatus: 'incomplete',
        incompleteCode: 'focused',
        incompleteReason: 'fit',
        failedExpectations: ['failed expectations'],
        deprecationWarnings: ['deprecations'],
      });
    });

    it('does not try to report completion if disconnected', async function() {
      this.loader.load.withArgs('jasmine-core')
        .and.returnValue(Promise.resolve(dummyCore(this.env)));
      await this.configure();
      this.loader.load.withArgs('aSpec.js').and.returnValue(Promise.resolve());

      let resolveExecute;
      this.env.execute
        .and.returnValue(new Promise(res => resolveExecute = res));
      this.clusterWorker.emit('message', {type: 'runSpecFile', filePath: 'aSpec.js'});

      await Promise.resolve();
      expect(this.clusterWorker.send).not.toHaveBeenCalledWith(
        {type: 'specFileDone'}
      );

      dispatchRepoterEvent(this.env, 'jasmineDone', {
        overallStatus: 'incomplete',
        incompleteCode: 'focused',
        incompleteReason: 'fit',
        order: 'should be ignored',
        failedExpectations: ['failed expectations'],
        deprecationWarnings: ['deprecations'],
      });

      this.clusterWorker.isConnected.and.returnValue(false);
      spyOn(console, 'error');
      resolveExecute();

      await Promise.resolve();
      await Promise.resolve();
      // No other messages should have been sent
      expect(this.clusterWorker.send.calls.argsFor(0)[0]).toEqual(
        {type: 'readyForConfig'});
      expect(this.clusterWorker.send.calls.argsFor(1)[0]).toEqual({type: 'booted'});
      expect(this.clusterWorker.send).toHaveBeenCalledTimes(2);
    });
  });

  sharedWorkerBehaviors(ParallelWorker);
});
