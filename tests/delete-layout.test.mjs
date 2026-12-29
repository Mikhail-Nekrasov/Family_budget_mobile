import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deleteIntroLayout } from '../src/utils/delete-intro-layout.ts';

const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('delete intro is fixed and its three actions use one footer', () => {
  const account = source('app/(budget)/settings/account.tsx');
  const intro = account.slice(account.indexOf('function DeleteIntro('), account.indexOf('export default function'));
  assert.ok(intro.includes('security.deleteIntro') && intro.includes('dataManagement.before'));
  assert.doesNotMatch(intro, /ScrollView/);
  assert.match(intro, /textAlign: 'left'/);
  const footer = account.slice(account.indexOf("{page !== 'main' && <View"));
  assert.match(footer, /gap: 12[\s\S]*rightIcon="dataExport"[\s\S]*rightIcon="delete"[\s\S]*rightIcon="cancel"/);
});

test('all deletion guidance ends with punctuation in each supported language', async () => {
  for (const code of ['ru', 'en', 'fr', 'es', 'fi', 'vi']) {
    const t = (await import('../src/i18n/' + code + '.ts'))[code];
    for (const value of [t.security.deleteIntro, t.security.transfer, t.security.warning, t.dataManagement.before]) {
      assert.match(value, /\.$/, code);
    }
  }
});

test('panda leaves space for both messages and three buttons on portrait screens', () => {
  for (const [w,h,top,bottom,minimum] of [
    [320,568,20,0,408], [360,640,24,24,418], [375,667,20,0,418], [375,812,50,34,474],
    [390,844,47,34,474], [393,852,59,34,474], [402,874,62,34,474], [430,932,59,34,453], [440,956,62,34,453],
  ]) {
    const layout = deleteIntroLayout(w,h,top,bottom,{ width: 248, height: 302, y: 434 },{ width: 852, height: 1846 });
    assert.ok(layout.imageHeight > 0 && layout.marginTop >= 0);
    assert.ok(h - top - bottom - 57 - layout.imageHeight - layout.marginTop >= minimum, String(w));
  }
});

test('startup no longer logs screen names and sync logs exclude raw errors', () => {
  assert.doesNotMatch(source('components/startup-layout.tsx'), /console\.|\[STARTUP\]/);
  const upload = source('components/automatic-budget-upload.tsx');
  for (const line of upload.split('\n').filter(line => line.includes('console.warn'))) {
    assert.doesNotMatch(line, /error\.|, error\)/);
  }
  assert.doesNotMatch(upload, /\$\{error\.(path|message)\}/);
});

test('the account screen mounts the deletion image before entering the flow', () => {
  const account = source('app/(budget)/settings/account.tsx');
  const screen = account.slice(account.indexOf('export default function SecurityScreen'));
  assert.doesNotMatch(screen, /\blayout\./);
  assert.match(screen, /marginTop: intro\.marginTop, width: intro\.imageWidth, height: intro\.imageHeight/);
  assert.match(screen, /<Image source=.*panda-delete-intro\.png.*fadeDuration=\{0\}[\s\S]*opacity: page === 'deleteIntro' \? 1 : 0[\s\S]*<DeleteIntro layout/);
  assert.equal(account.split('panda-delete-intro.png').length, 2);
});

test('Russian account wording retains the agreed email exception', async () => {
  const { ru } = await import('../src/i18n/ru.ts');
  assert.equal(ru.security.account, 'Учётная запись');
  assert.equal(ru.security.needEmail, 'У аккаунта нет подтверждённой почты');
  assert.equal(source('i18n/ru.ts').match(/аккаунт/giu)?.length, 1);
});
