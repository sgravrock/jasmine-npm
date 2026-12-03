const EventEmitter = require('node:events');
const WatchWorker = require("../../lib/watch/watch_worker");
const {sharedWorkerBehaviors, stubProcess, poll} = require("../shared_worker_behaviors");

describe('WatchWorker', function() {
  let clusterWorker;

  beforeEach(function () {
    clusterWorker = new EventEmitter();
    clusterWorker.send = jasmine.createSpy('clusterWorker.send');
    clusterWorker.isConnected = jasmine.createSpy(
      'clusterWorker.isConnected'
    ).and.returnValue(true);
  });

  it('sends a readyForConfig message', function() {
    new WatchWorker({
      clusterWorker,
      process: stubProcess()
    });

    expect(clusterWorker.send).toHaveBeenCalledWith({type: 'readyForConfig'});
  });

  describe('WHen a findDependencies message is received', function() {
    it('replies with the dependency graph', async function() {
      const roots = ['a', 'b'];
      const dependencyGraph = {a: ['c, d'], b: ['e', 'f']};
      const findDependents = jasmine.createSpy('findDependents')
        .and.returnValue(Promise.resolve(dependencyGraph));
      new WatchWorker({
        clusterWorker,
        findDependencies: findDependents,
        process: stubProcess()
      });
      clusterWorker.send.calls.reset();

      clusterWorker.emit('message', {type: 'findDependencies', roots});

      await poll(() => clusterWorker.send.calls.any());
      expect(clusterWorker.send).toHaveBeenCalledWith({
        type: 'fullDependencyGraph',
        data: dependencyGraph
      });
    });
  });

  sharedWorkerBehaviors(WatchWorker);
});
