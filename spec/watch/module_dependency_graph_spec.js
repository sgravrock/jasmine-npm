const { pathToFileURL } = require('node:url');
const {findDependencies, transitiveDependents} = require('../../lib/watch/module_dependendy_graph');

describe("Module dependency graph utilities", function() {
  describe('findDependents', function () {
    // Somewhat redundant with the integration test below, but has the advantage
    // of running on all Node versions.
    it('finds direct and indirect dependencies of the specified roots', async function () {
      const registry = new FakeHookRegistry();
      const loader = new FakeLoader();
      const options = {
        loader,
        registerHooks: registry.registerHooks.bind(registry) };

      const promise = findDependencies(['foo', 'bar'], options);

      await fastPoll(() => registry.resolve && loader.resolvers.foo);

      registry.addResolution('foo',
        {parentURL: 'parent of foo'}, {url: 'url of foo'});
      registry.addResolution('baz',
        {parentURL: 'url of foo'}, {url: 'url of baz'});
      registry.addResolution('qux',
        {parentURL: 'url of baz'}, {url: 'url of qux'});
      registry.addResolution('qux',
        {parentURL: 'url of foo'}, {url: 'url of qux'});
      registry.addResolution('wombat',
        {parentURL: 'url of baz'}, {url: 'url of wombat'});

      loader.resolvers.foo();

      await fastPoll(() => loader.resolvers.bar);
      registry.addResolution('bar', {parentURL: 'parent of bar'}, {url: 'url of bar'});
      loader.resolvers.bar();

      const urlDependencies = await promise;

      expect(urlDependencies).toEqual({
        'url of foo': ['parent of foo'],
        'url of bar': ['parent of bar'],
        'url of baz': ['url of foo'],
        'url of qux': ['url of baz', 'url of foo'],
        'url of wombat': ['url of baz'],
      });
    });

    it('tolerates a modified specifier', async function () {
      const registry = new FakeHookRegistry();
      const loader = new FakeLoader();
      const options = {
        loader,
        registerHooks: registry.registerHooks.bind(registry) };

      const promise = findDependencies(['foo'], options);
      await fastPoll(() => registry.resolve && loader.resolvers.foo);
      registry.addResolution('something else', {parentURL: 'parent of foo'}, {url: 'url of foo'});
      loader.resolvers.foo();
      const urlDependencies = await promise;

      expect(urlDependencies).toEqual({
        'url of foo': ['parent of foo'],
      });
    });

    it('ignores a resolution with falsy parentURL', async function () {
      const registry = new FakeHookRegistry();
      const loader = new FakeLoader();
      const options = {
        loader,
        registerHooks: registry.registerHooks.bind(registry) };

      const promise = findDependencies(['foo'], options);
      await fastPoll(() => registry.resolve && loader.resolvers.foo);
      registry.addResolution('foo', {parentURL: 'parent of foo'}, {url: 'url of foo'});
      registry.addResolution('something else', {}, {url: 'url of something else'});
      loader.resolvers.foo();
      const urlDependencies = await promise;

      expect(urlDependencies).toEqual({
        'url of foo': ['parent of foo'],
      });
    });

    it('passes specifier and context the next resolver', async function () {
      const registry = new FakeHookRegistry();
      const loader = new FakeLoader();
      const options = {
        loader,
        registerHooks: registry.registerHooks.bind(registry) };

      const promise = findDependencies(['foo'], options);

      await fastPoll(() => registry.resolve && loader.resolvers.foo);

      const specifier = 'the specifier';
      const context = {parentURL: 'parent of foo'};
      const nextResolve = jasmine.createSpy('nextResolve')
        .and.returnValue({url: 'url of foo'});
      registry.resolve(specifier, context, nextResolve);
      loader.resolvers.foo();

      await promise;
      expect(nextResolve).toHaveBeenCalledWith(specifier, context);
    });

    it('installs and uninstalls a resolve hook', async function() {
      const deregister = jasmine.createSpy('deregister');
      const registerHooks = jasmine.createSpy('registerHooks')
        .and.returnValue({ deregister });
      const loader = new FakeLoader();

      const promise = findDependencies(['foo'], {registerHooks, loader});
      expect(registerHooks).toHaveBeenCalledOnceWith({
        resolve: jasmine.any(Function)
      });

      await fastPoll(() => loader.resolvers.foo);
      expect(deregister).not.toHaveBeenCalled();

      loader.resolvers.foo();
      await promise;
      expect(deregister).toHaveBeenCalled();
    });

    describe('integration with Node', function () {
      let hooks;

      afterEach(function () {
        if (hooks) {
          hooks.deregister();
          hooks = null;
        }
      });

      it('works with Node module customization hooks', async function () {
        const nodeMajorVersion = process.version.replace(/^v/, '').split('.')[0];
        if (parseInt(nodeMajorVersion, 10) < 26) {
          notApplicable('Requires at least Node 26');
        }

        const basePath = '../fixtures/dependency-graph/';
        const urlDependencies = await findDependencies([
          require.resolve(basePath + 'root.cjs'),
          require.resolve(basePath + 'root.mjs'),
        ]);

        for (const v of Object.values(urlDependencies)) {
          v.sort();
        }

        const urls = {
          'loader.js': toUrlString('../../lib/loader.js')
        };
        const names = ['root.cjs', 'root.mjs', 'shared.cjs', 'shared.mjs',
          'intermediate.mjs', 'leaf.mjs'];
        for (const name of names) {
          urls[name] = toUrlString(basePath + name);
        }

        expect(urlDependencies).toEqual({
          [urls['shared.cjs']]: [urls['root.cjs'], urls['root.mjs']],
          [urls['shared.mjs']]: [urls['intermediate.mjs'], urls['root.mjs']],
          [urls['intermediate.mjs']]: [urls['root.mjs']],
          [urls['leaf.mjs']]: [urls['intermediate.mjs']],

          // Including the loader's dependencies isn't actually desirable,
          // but it doesn't hurt anything either, and including them is
          // probably safer than filtering them out.
          [urls['root.cjs']]: [urls['loader.js']],
          [urls['root.mjs']]: [urls['loader.js']],
        });

        function toUrlString(specifier) {
          return pathToFileURL(require.resolve(specifier)).toString();
        }
      });
    });

    class FakeHookRegistry {
      addResolution(specifier, context, result) {
        this.resolve(specifier, context, () => result);
      }

      registerHooks({resolve}) {
        this.resolve = resolve;
        return { deregister() {} };
      }
    }

    class FakeLoader {
      constructor() {
        this.resolvers = {};
      }

      load(specifier) {
        return new Promise(resolve => {
          this.resolvers[specifier] = resolve;
        });
      }
    }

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

  describe('transitiveDependents', function() {
    it('returns direct and indirect dependents of the specified module', function() {
      const deps = {
        bar: ['foo'],
        baz: ['bar'],
        wombat: ['baz'],
        graut: ['qux'],
      };
      const result = transitiveDependents(deps, 'wombat');
      expect(result).toEqual(new Set(['bar', 'baz', 'foo']));
    });
  });
});
