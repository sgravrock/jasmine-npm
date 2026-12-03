const EventEmitter = require('node:events');

function sharedWorkerBehaviors(WorkerClass) {
  describe('Shared worker behaviors', function() {
    let clusterWorker;

    beforeEach(function() {
      clusterWorker = new EventEmitter();
      clusterWorker.send = jasmine.createSpy('clusterWorker.send');
      clusterWorker.isConnected = jasmine.createSpy(
        'clusterWorker.isConnected'
      ).and.returnValue(true);
    });

    describe('When a configure event is received', function() {
      it('can use a caller-supplied jasmine-core', async function () {
        const loader = jasmine.createSpyObj('loader', ['load']);
        const core = dummyCore();
        loader.load.and.returnValue(Promise.resolve(core));
        new WorkerClass({
          loader,
          clusterWorker,
          process: stubProcess()
        });

        clusterWorker.emit('message', {
          type: 'configure',
          configuration: {
            jasmineCorePath: './path/to/jasmine-core.js',
            helpers: [],
          }
        });
        await Promise.resolve();

        expect(loader.load).toHaveBeenCalledWith('./path/to/jasmine-core.js');
        expect(loader.load).not.toHaveBeenCalledWith('jasmine-core');
      });

      it('installs globals if globals is undefined', async function () {
        const loader = jasmine.createSpyObj('loader', ['load']);
        const core = dummyCore();
        spyOn(core, 'installGlobals');
        loader.load.and.returnValue(Promise.resolve(core));
        const jasmineWorker = new WorkerClass({
          loader,
          clusterWorker: clusterWorker,
          process: stubProcess()
        });

        clusterWorker.emit('message', {
          type: 'configure',
          configuration: {
            helpers: [],
          }
        });
        await waitForEnvPromise(jasmineWorker);

        expect(loader.load).toHaveBeenCalledWith('jasmine-core');
        expect(core.installGlobals).toHaveBeenCalled();
      });

      it('does not install globals if globals is false', async function() {
        const loader = jasmine.createSpyObj('loader', ['load']);
        const core = dummyCore();
        spyOn(core, 'installGlobals');
        loader.load.and.returnValue(Promise.resolve(core));
        const jasmineWorker = new WorkerClass({
          loader,
          clusterWorker: clusterWorker,
          process: stubProcess()
        });

        clusterWorker.emit('message', {
          type: 'configure',
          configuration: {
            globals: false,
            helpers: [],
          }
        });
        await waitForEnvPromise(jasmineWorker);

        expect(loader.load).toHaveBeenCalledWith('jasmine-core');
        expect(core.installGlobals).not.toHaveBeenCalled();
      });

      it('boots jasmine-core normally if globals is true', async function() {
        const loader = jasmine.createSpyObj('loader', ['load']);
        const core = dummyCore();
        spyOn(core, 'installGlobals');
        loader.load.and.returnValue(Promise.resolve(core));
        const jasmineWorker = new WorkerClass({
          loader,
          clusterWorker: clusterWorker,
          process: stubProcess()
        });

        clusterWorker.emit('message', {
          type: 'configure',
          configuration: {
            globals: true,
            helpers: [],
          }
        });
        await waitForEnvPromise(jasmineWorker);

        expect(loader.load).toHaveBeenCalledWith('jasmine-core');
        expect(core.installGlobals).toHaveBeenCalled();
      });

      it('sends a fatalError message when the core module fails to load', async function() {
        const error = new Error('core loading failed');
        const loader = {
          load() {
            return Promise.reject(error);
          }
        };
        new WorkerClass({
          loader,
          clusterWorker: clusterWorker,
          process: stubProcess()
        });

        clusterWorker.emit('message', {
          type: 'configure',
          configuration: {}
        });
        await new Promise(res => setTimeout(res));

        expect(clusterWorker.send).toHaveBeenCalledWith(
          {
            type: 'fatalError',
            error: {
              message: error.message,
              stack: error.stack
            },
          }
        );
      });

      it('creates and configures an env', async function() {
        const env = jasmine.createSpyObj('env', [
          'configure', 'addReporter', 'setParallelLoadingState'
        ]);
        const loader = {
          load() {
            return Promise.resolve(dummyCore(env));
          }
        };
        new WorkerClass({
          loader,
          clusterWorker: clusterWorker,
          process: stubProcess()
        });
        const envConfig = {
          stopSpecOnExpectationFailure: true,
        };

        clusterWorker.emit('message', {
          type: 'configure',
          configuration: {
            helpers: [],
            env: envConfig,
          }
        });
        await new Promise(res => setTimeout(res));

        expect(env.configure).toHaveBeenCalledWith(envConfig);
      });

      it('supports custom loaders', async function() {
        function customLoader(path) {
          return new Promise((resolve, reject) => {
            if (path === 'jasmine-core') {
              resolve(dummyCore());
            } else {
              reject(new Error(`Unexpected path: ${path}`));
            }
          });
        }

        const initialLoader = {
          load(path) {
            return new Promise((resolve, reject) => {
              if (path === 'some/loader/module') {
                resolve(customLoader);
              } else {
                reject(new Error(`Unexpected path: ${path}`));
              }
            });
          }
        };

        const jasmineWorker = new WorkerClass({
          loader: initialLoader,
          clusterWorker: clusterWorker,
          process: stubProcess()
        });

        clusterWorker.emit('message', {
          type: 'configure',
          configuration: {
            loader: 'some/loader/module',
          }
        });
        await new Promise(res => setTimeout(res));

        expect(jasmineWorker.loader_).toEqual({load: customLoader});
      });
    });

    describe('Handling reporter events', function() {
      const forwardedEvents = ['suiteStarted', 'suiteDone', 'specStarted', 'specDone'];
      const nonForwardedEvents = ['jasmineStarted', 'jasmineDone'];

      for (const eventName of forwardedEvents) {
        it(`forwards ${eventName} to the primary if connected`, async function() {
          const env = jasmine.createSpyObj(
            'env', ['execute', 'parallelReset', 'addReporter']
          );
          const loader = jasmine.createSpyObj('loader', ['load']);
          loader.load.withArgs('jasmine-core')
            .and.returnValue(Promise.resolve(dummyCore(env)));
          clusterWorker.id = 17;
          const jasmineWorker = new WorkerClass({
            loader,
            clusterWorker: clusterWorker,
            process: stubProcess()
          });

          clusterWorker.emit('message', {
            type: 'configure',
            configuration: {
              helpers: [],
            }
          });
          await waitForEnvPromise(jasmineWorker);

          const payload = {
            id: 'foo',
            description: 'a spec or suite'
          };
          dispatchRepoterEvent(env, eventName, payload);

          expect(clusterWorker.send).toHaveBeenCalledWith({
            type: 'reporterEvent',
            eventName,
            payload: {
              id: '17-foo',
              description: 'a spec or suite'
            }
          });

          clusterWorker.send.calls.reset();
          clusterWorker.isConnected.and.returnValue(false);
          spyOn(console, 'error');
          dispatchRepoterEvent(env, eventName, payload);

          expect(clusterWorker.send).not.toHaveBeenCalled();
        });
      }

      for (const eventName of nonForwardedEvents) {
        it(`does not forward ${eventName}`, async function () {
          const env = jasmine.createSpyObj(
            'env', ['execute', 'parallelReset', 'addReporter', 'setParallelLoadingState']
          );
          const loader = jasmine.createSpyObj('loader', ['load']);
          loader.load.withArgs('jasmine-core')
            .and.returnValue(Promise.resolve(dummyCore(env)));
          const jasmineWorker = new WorkerClass({
            loader,
            clusterWorker: clusterWorker,
            process: stubProcess()
          });

          clusterWorker.emit('message', {
            type: 'configure',
            configuration: {
              helpers: [],
            }
          });
          await waitForEnvPromise(jasmineWorker);

          dispatchRepoterEvent(env, eventName, {});

          // No other messages should have been sent
          expect(clusterWorker.send.calls.argsFor(0)[0]).toEqual(
            {type: 'readyForConfig'});
          expect(clusterWorker.send.calls.argsFor(1)[0]).toEqual({type: 'booted'});
          expect(clusterWorker.send).toHaveBeenCalledTimes(2);
        });
      }

      for (const eventName of ['specDone', 'suiteDone']) {
        it(`handles non-serializable expected values in ${eventName}`, async function() {
          const env = jasmine.createSpyObj(
            'env', ['execute', 'parallelReset', 'addReporter']
          );
          const loader = jasmine.createSpyObj('loader', ['load']);
          loader.load.withArgs('jasmine-core')
            .and.returnValue(Promise.resolve(dummyCore(env)));
          const jasmineWorker = new WorkerClass({
            loader,
            clusterWorker: clusterWorker,
            process: stubProcess()
          });

          clusterWorker.emit('message', {
            type: 'configure',
            configuration: {
              helpers: [],
            }
          });
          await waitForEnvPromise(jasmineWorker);

          clusterWorker.send.calls.reset();
          clusterWorker.send.and.callFake(function(msg) {
            // Throw if msg is not serializable
            JSON.stringify(msg);
          });
          const notSerializable = BigInt(0);
          dispatchRepoterEvent(env, eventName, {
            failedExpectations: [{expected: 'ok', actual: notSerializable}],
            passedExpectations: [{expected: notSerializable, actual: 'ok'}],
          });

          expect(clusterWorker.send).toHaveBeenCalledWith({
            type: 'reporterEvent',
            eventName,
            payload: jasmine.objectContaining({
              failedExpectations: [{expected: 'ok', actual: '<not serializable>'}],
              passedExpectations: [{expected: '<not serializable>', actual: 'ok'}],
            })
          });
        });
      }
    });

    it('reports unhandled promise rejections', async function() {
      const process = jasmine.createSpyObj('process', ['on']);
      new WorkerClass({
        process,
        loader: { load() {} },
        clusterWorker,
      });

      expect(process.on).toHaveBeenCalledWith(
        'unhandledRejection',
        jasmine.any(Function)
      );
      const onCall = process.on.calls.all()
        .filter(c => c.args[0] === 'unhandledRejection')
        [0];

      const error = new Error('nope');
      onCall.args[1](error);

      expect(clusterWorker.send).toHaveBeenCalledWith({
        type: 'unhandledRejection',
        error: {
          message: error.message,
          stack: error.stack
        }
      });
    });

    it('reports unhandled exceptions', async function() {
      const process = jasmine.createSpyObj('process', ['on']);
      new WorkerClass({
        process,
        loader: { load() {} },
        clusterWorker,
      });

      expect(process.on).toHaveBeenCalledWith(
        'uncaughtException',
        jasmine.any(Function)
      );
      const onCall = process.on.calls.all()
        .filter(c => c.args[0] === 'uncaughtException')
        [0];

      const error = new Error('nope');
      onCall.args[1](error);

      expect(clusterWorker.send).toHaveBeenCalledWith({
        type: 'uncaughtException',
        error: {
          message: error.message,
          stack: error.stack
        }
      });
    });

    it('does not try to report unhandled exceptions if disconnected', async function() {
      const process = jasmine.createSpyObj('process', ['on']);
      new WorkerClass({
        process,
        loader: { load() {} },
        clusterWorker,
      });

      expect(process.on).toHaveBeenCalledWith(
        'uncaughtException',
        jasmine.any(Function)
      );
      const onCall = process.on.calls.all()
        .filter(c => c.args[0] === 'uncaughtException')
        [0];

      clusterWorker.isConnected.and.returnValue(false);
      spyOn(console, 'error');
      clusterWorker.send.calls.reset();
      const error = new Error('nope');
      onCall.args[1](error);

      expect(clusterWorker.send).not.toHaveBeenCalled();
    });

    it('does not try to report unhandled rejections if disconnected', async function() {
      const process = jasmine.createSpyObj('process', ['on']);
      new WorkerClass({
        process,
        loader: { load() {} },
        clusterWorker,
      });

      expect(process.on).toHaveBeenCalledWith(
        'unhandledRejection',
        jasmine.any(Function)
      );
      const onCall = process.on.calls.all()
        .filter(c => c.args[0] === 'unhandledRejection')
        [0];

      clusterWorker.isConnected.and.returnValue(false);
      spyOn(console, 'error');
      clusterWorker.send.calls.reset();
      const error = new Error('nope');
      onCall.args[1](error);

      expect(clusterWorker.send).not.toHaveBeenCalled();
    });
  });
}

function dummyCore(env) {
  function getEnv() {
    return env || {
      addReporter() {},
      parallelReset() {},
      setParallelLoadingState() {},
    };
  }

  return {
    jasmine: {getEnv},
    installGlobals() {}
  };
}

function stubProcess() {
  return {
    on() {
    }
  };
}

async function waitForEnvPromise(jasmineWorker) {
  await poll(() => !!jasmineWorker.envPromise_);
  await(jasmineWorker.envPromise_);
}

function dispatchRepoterEvent(env, eventName, payload) {
  expect(env.addReporter).toHaveBeenCalled();

  for (const [reporter] of env.addReporter.calls.allArgs()) {
    if (reporter[eventName]) {
      reporter[eventName](payload);
      dispatched = true;
    }
  }
}

async function poll(predicate) {
  return new Promise(function(resolve, reject) {
    function check() {
      try {
        if (predicate()) {
          resolve();
        } else {
          setTimeout(check);
        }
      } catch (e) {
        reject(e);
      }
    }

    check();
  });
}

module.exports = {
  sharedWorkerBehaviors,
  dispatchRepoterEvent,
  waitForEnvPromise,
  dummyCore,
  stubProcess,
  poll
};
