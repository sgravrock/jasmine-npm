const {EventEmitter} = require('node:events');
const {JasmineCluster, JasmineWorker} = require('../lib/cluster');

describe('cluster', function () {
  describe('JasmineCluster', function () {
    let subject, nodeCluster;

    beforeEach(function () {
      nodeCluster = jasmine.createSpyObj('nodeCluster',
        ['setupPrimary', 'fork', 'disconnect']);
      subject = new JasmineCluster({cluster: nodeCluster});
    });

    describe('#setupPrimary', function () {
      it('forwards to the underlying Node cluster', function () {
        const options = {some: 'options'};
        subject.setupPrimary(options);
        expect(nodeCluster.setupPrimary).toHaveBeenCalledWith(options);
      });
    });

    describe('#disconnect', function () {
      it('forwards to the underlying Node cluster', async function () {
        const promise = subject.disconnect();

        expect(nodeCluster.disconnect).toHaveBeenCalledWith(
          jasmine.any(Function));
        await expectAsync(promise).toBePending();

        nodeCluster.disconnect.calls.argsFor(0)[0]();
        await expectAsync(promise).toBeResolved();
      });
    });

    describe('#fork', function () {
      it('forks a worker and adds it to the workers array', function () {
        const worker = jasmine.createSpyObj('worker', ['on']);
        nodeCluster.fork.and.returnValue(worker);

        const result = subject.fork();

        expect(result).toBeInstanceOf(JasmineWorker);
        expect(subject.workers[0]).toBe(result);
        expect(worker.on).toHaveBeenCalledWith('exit', jasmine.any(Function));
      });
    });

    it('removes an exited worker from the array', function () {
      const nodeWorkers = [];
      nodeCluster.fork.and.callFake(function () {
        const w = new EventEmitter();
        nodeWorkers.push(w);
        return w;
      });

      subject.fork();
      subject.fork();
      expect(nodeWorkers.length).toEqual(2);

      const shouldBeRetained = subject.workers[1];
      nodeWorkers[0].emit('exit');

      expect(subject.workers).toEqual([jasmine.is(shouldBeRetained)]);
    });
  });


  describe('JasmineWorker', function () {
    let subject, nodeWorker;

    beforeEach(function () {
      nodeWorker = new EventEmitter();
      nodeWorker.send = jasmine.createSpy('nodeWorker.send');
      subject = new JasmineWorker(nodeWorker);
    });

    describe('#configure', function () {
      it('does not initially send any messages to the worker', function () {
        subject.configure({});
        expect(nodeWorker.send).not.toHaveBeenCalled();
      });

      it('sends the configuration in response to a readyForConfig message', function () {
        const config = {some: 'configuration'};
        subject.configure(config);
        nodeWorker.emit('message', {type: 'readyForConfig'});
        expect(nodeWorker.send).toHaveBeenCalledWith({
          type: 'configure',
          configuration: config,
        });
      });

      it('resolves the returned promise in response to a booted message', async function () {
        const promise = subject.configure({});
        await expectAsync(promise).toBePending();
        nodeWorker.emit('message', {type: 'booted'});
        await expectAsync(promise).toBeResolved();
      });

      it('emits a fatalError event in response to a fatalError message', async function () {
        const promise = subject.configure({});
        const handler = jasmine.createSpy('fatalError handler');
        subject.on('fatalError', handler);
        nodeWorker.emit('message', { type: 'fatalError', error: {stack: ''} });

        expect(handler).toHaveBeenCalled();

        // fatalError events after booting should also be reported
        nodeWorker.emit('message', {type: 'booted'});
        await promise;
        handler.calls.reset();
        nodeWorker.emit('message', { type: 'fatalError', error: {stack: ''} });

        expect(handler).toHaveBeenCalled();
      });
    });
  });
});
