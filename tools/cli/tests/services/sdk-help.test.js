const { describe, it, before } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let help;
before(async () => {
  help = await import(pathToFileURL(path.join(__dirname, '..', '..', 'services', 'sdk', 'help.mjs')).href);
});

class BaseSDK {
  callApi() {}
}
class Entities extends BaseSDK {
  getList(query) { return query; }
}
class Workspaces extends BaseSDK {
  getWorkspace(workspaceId) { return workspaceId; }
  remove() { throw new Error('help must not call it'); }
}
class Sdk extends BaseSDK {
  constructor() {
    super();
    this.workspaces = new Workspaces();
  }
  entities() { return new Entities(); }
}

const show = (tokens, declarations) => help.formatHelp(help.resolvePath(new Sdk(), tokens), declarations);

describe('sdk help', () => {
  it('lists groups and methods at the root, without request helpers', () => {
    const text = show([]);
    assert.match(text, /Groups:\n {2}workspaces/);
    assert.match(text, /entities <blueprintKey>|entities/);
    assert.doesNotMatch(text, /callApi/);
  });

  it('lists the methods of a group', () => {
    const text = show(['workspaces']);
    assert.match(text, /getWorkspace <workspaceId>/);
    assert.match(text, /qelos sdk workspaces <name> --help/);
  });

  it('describes a method with the types and optional markers declared for it', () => {
    const declarations = { Workspaces: { getWorkspace: [{ name: 'workspaceId', optional: true, type: 'string' }] } };
    const text = show(['workspaces.getWorkspace'], declarations);
    assert.match(text, /Usage: qelos sdk workspaces getWorkspace \[workspaceId\]/);
    assert.match(text, /workspaceId {2}optional {2}string/);
  });

  it('does not call the method it describes', () => {
    assert.match(show(['workspaces', 'remove', 'abc']), /Takes no arguments/);
  });

  it('looks inside what a factory builds', () => {
    assert.match(show(['entities', 'todo']), /qelos sdk entities todo <name>[\s\S]*getList <query>/);
  });

  it('suggests the close name for an unknown one', () => {
    const target = help.resolvePath(new Sdk(), ['workspace', 'getWorkspace']);
    assert.strictEqual(target.kind, 'unknown');
    assert.match(help.formatHelp(target), /Did you mean "workspaces"\?/);
  });

  it('reads the installed SDK declarations', async () => {
    const { sdk, declarations } = await help.loadSdkSurface();
    const text = help.formatHelp(help.resolvePath(sdk, ['users', 'getList']), declarations);
    assert.match(text, /\[filters\]/);
    assert.match(text, /filters {2}optional/);
  });
});
