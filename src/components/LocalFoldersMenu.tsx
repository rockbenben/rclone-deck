import { t } from '../i18n';
import { ArrowDownOutlined, ArrowUpOutlined, DownOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { Button, Dropdown, Menu, Modal, Space } from 'antd';
import type { MenuRef } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { listLocalFolders, openLocalFolder } from '../api';
import { errNote } from '../errors';
import { useStoredJson } from '../prefs';
import type { ShortNote } from '../types';

function decodeFolderOrder(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((path): path is string => typeof path === 'string') : [];
}

export function LocalFoldersMenu({ onError }: { onError: (label: string, note: ShortNote) => void }) {
  const [open, setOpen] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [folders, setFolders] = useState<string[] | null>();
  const [order, setOrder] = useStoredJson('deck.localFolderOrder', decodeFolderOrder);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<MenuRef>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void listLocalFolders().then((result) => {
      if (active) setFolders(result);
    }, (error: unknown) => {
      if (!active) return;
      setFolders(null);
      onError('读取本地目录', errNote(error));
    });
    return () => { active = false; };
  }, [open, onError]);

  useEffect(() => {
    // The first focusable item arrives after the dropdown opens.
    if (open && folders?.length && document.activeElement === trigger.current) {
      menu.current?.focus({ preventScroll: true });
    }
  }, [open, folders]);

  const dismiss = () => {
    trigger.current?.focus();
    setOpen(false);
  };
  const handleEscape = (event: KeyboardEvent) => {
    if (!open || event.key !== 'Escape') return;
    event.stopPropagation();
    dismiss();
  };

  const remaining = new Set(folders ?? []);
  const orderedFolders = [...order.filter((path) => remaining.delete(path)), ...remaining];
  const moveFolder = (index: number, step: -1 | 1) => {
    const next = [...orderedFolders];
    const target = index + step;
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
  };

  const folderItems = orderedFolders.map((path, index) => ({
    key: String(index),
    label: <span className="local-folder-path">{path}</span>,
    onClick: () => {
      dismiss();
      void openLocalFolder(path).catch((error: unknown) => onError('打开目录', errNote(error)));
    },
  }));
  const items = folderItems.length ? folderItems : [{
    key: 'status',
    label: folders === undefined ? t('正在读取目录…')
      : folders === null ? t('目录列表读取失败') : t('已保存的任务里没有本地目录'),
    disabled: true,
  }];
  const menuItems = folderItems.length > 1 ? [
    ...items,
    { type: 'divider' as const },
    { key: 'sort', label: t('调整顺序'), onClick: () => { dismiss(); setSorting(true); } },
  ] : items;

  return (
    <>
      <Dropdown trigger={['click']} placement="bottomLeft" open={open} autoFocus
        onOpenChange={(next) => {
          if (next) setFolders(undefined);
          setOpen(next);
        }}
        popupRender={() => <Menu ref={menu} className="local-folder-menu" items={menuItems} onKeyDown={handleEscape} />}>
        <Button ref={trigger} icon={<FolderOpenOutlined />} aria-haspopup="menu" aria-expanded={open}
          onKeyDown={handleEscape}>{t('打开本地目录') + ' '}<DownOutlined aria-hidden="true" />
        </Button>
      </Dropdown>
      <Modal open={sorting} title={t('调整目录顺序')} width={560} onCancel={() => setSorting(false)}
        footer={<Button onClick={() => setSorting(false)}>{t('完成')}</Button>}>
        <p>{t('用箭头移动目录，顺序会自动保存。')}</p>
        <ol className="local-folder-order">
          {orderedFolders.map((path, index) => (
            <li key={path}>
              <span className="local-folder-path">{path}</span>
              <Space size={4}>
                <Button size="small" icon={<ArrowUpOutlined />} title={t('上移')} aria-label={t('上移 {0}', path)}
                  disabled={index === 0} onClick={() => moveFolder(index, -1)} />
                <Button size="small" icon={<ArrowDownOutlined />} title={t('下移')} aria-label={t('下移 {0}', path)}
                  disabled={index === orderedFolders.length - 1} onClick={() => moveFolder(index, 1)} />
              </Space>
            </li>
          ))}
        </ol>
      </Modal>
    </>
  );
}
