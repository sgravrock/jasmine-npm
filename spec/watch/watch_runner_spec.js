const path = require('node:path');
const EventEmitter = require('node:events');
const WatchRunner = require('../../lib/watch/watch_runner');
const {sharedRunnerBehaviors} = require('../shared_runner_behaviors');

describe('WatchRunner', function() {
  beforeEach(function() {
    this.cluster = jasmine.createSpyObj(
      'cluster',
      ['configurePrimary', 'fork'],
    );
    this.cluster.fork.and.callFake(() => {
      this.worker = new EventEmitter();
      this.worker.send = jasmine.createSpy('worker.send');
      return this.worker;
    });

    this.testJasmine = new WatchRunner({
      cluster: this.cluster
    });
  });

  sharedRunnerBehaviors(function(options) {
    return new WatchRunner(options);
  });

  describe('#start', function() {
    it('gets the dependency graph from a worker', async function() {
      this.testJasmine.start();

      expect(this.cluster.configurePrimary).toHaveBeenCalledWith({
        exec: path.join(__dirname, '../../bin/watch-worker.js')
      });
      expect(this.cluster.fork).toHaveBeenCalled();
      throw new Error('todo');
    });
  });
});

// function stubCore() {
//   return {
//     jasmine: {
//       Timer,
//       ParallelReportDispatcher: StubParallelReportDispatcher
//     },
//     files: []
//   };
// }
