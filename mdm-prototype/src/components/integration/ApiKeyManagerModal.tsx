import React, { useEffect, useState } from 'react';
import { Button, Form, Input, InputNumber, Modal, Switch, message } from 'antd';
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import type {
  MdmVersion,
  ModelMeta,
  SubscriptionApiKey,
  SubscriptionView,
  VersionFlag,
} from '../../types';
import { generateRandomApiKey } from '../../utils/subscriptionEngine';
import { SubscriptionTreeTransfer } from './SubscriptionTreeTransfer';

interface ApiKeyManagerModalProps {
  open: boolean;
  editingKey: SubscriptionApiKey | null;
  subscriptions: SubscriptionView[];
  models: Record<string, ModelMeta>;
  versions: MdmVersion[];
  flags: VersionFlag[];
  onClose: () => void;
  onSave: (record: SubscriptionApiKey) => void;
}

export const ApiKeyManagerModal: React.FC<ApiKeyManagerModalProps> = ({
  open,
  editingKey,
  subscriptions,
  models,
  versions,
  flags,
  onClose,
  onSave,
}) => {
  const [form] = Form.useForm();
  const [generatedKey, setGeneratedKey] = useState<{ apiKey: string; keyPrefix: string }>({
    apiKey: '',
    keyPrefix: '',
  });
  const [boundSubscriptionIds, setBoundSubscriptionIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    if (editingKey) {
      setGeneratedKey({ apiKey: editingKey.apiKey, keyPrefix: editingKey.keyPrefix });
      setBoundSubscriptionIds(editingKey.boundSubscriptionIds || []);
      form.setFieldsValue({
        name: editingKey.name,
        consumerSystem: editingKey.consumerSystem || '',
        rateLimitQps: editingKey.rateLimitQps || 200,
        enabled: editingKey.status === 'Active',
        description: editingKey.description || '',
      });
    } else {
      const fresh = generateRandomApiKey();
      setGeneratedKey(fresh);
      setBoundSubscriptionIds([]);
      form.setFieldsValue({
        name: '',
        consumerSystem: '',
        rateLimitQps: 200,
        enabled: true,
        description: '',
      });
    }
  }, [open, editingKey, form]);

  const handleRegenerate = () => {
    const fresh = generateRandomApiKey();
    setGeneratedKey(fresh);
    message.info('已生成新密钥，保存后生效');
  };

  const handleOk = async () => {
    const vals = await form.validateFields();
    const next: SubscriptionApiKey = {
      id: editingKey ? editingKey.id : `ak-${Date.now()}`,
      name: vals.name.trim(),
      consumerSystem: (vals.consumerSystem || '').trim(),
      apiKey: generatedKey.apiKey,
      keyPrefix: generatedKey.keyPrefix,
      boundSubscriptionIds,
      status: vals.enabled ? 'Active' : 'Disabled',
      rateLimitQps: vals.rateLimitQps || 200,
      description: (vals.description || '').trim(),
      createdAt:
        editingKey?.createdAt || new Date().toISOString().slice(0, 16).replace('T', ' '),
      lastUsedAt: editingKey?.lastUsedAt,
    };
    onSave(next);
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      onOk={handleOk}
      width={960}
      destroyOnClose
      className="mdm-form-modal"
      title={editingKey ? `编辑授权：${editingKey.name}` : '创建 API Key'}
      okText={editingKey ? '保存' : '创建'}
    >
      <Form form={form} layout="vertical" size="small">
        <div className="grid grid-cols-12 gap-3">
          <Form.Item
            name="name"
            label="凭证 / 客户端名称"
            rules={[{ required: true, message: '请输入凭证名称' }]}
            className="col-span-5 mb-2.5"
          >
            <Input placeholder="如 CRM 客户中台生产凭证" />
          </Form.Item>
          <Form.Item name="consumerSystem" label="消费方系统标识" className="col-span-3 mb-2.5">
            <Input placeholder="如 Salesforce / SAP / BI" />
          </Form.Item>
          <Form.Item name="rateLimitQps" label="限流配额 (QPS)" className="col-span-2 mb-2.5">
            <InputNumber min={10} max={5000} step={50} className="w-full" />
          </Form.Item>
          <Form.Item
            name="enabled"
            label="凭证状态"
            valuePropName="checked"
            className="col-span-2 mb-2.5"
          >
            <Switch className="mdm-status-switch" checkedChildren="启用" unCheckedChildren="禁用" />
          </Form.Item>
        </div>

        <Form.Item label="API Key（模拟凭证，请勿用于生产环境）" className="mb-2.5">
          <div className="flex items-center gap-2">
            <Input
              readOnly
              value={generatedKey.apiKey}
              className="font-mono text-xs bg-slate-50"
            />
            <Button
              icon={<CopyOutlined />}
              onClick={() => {
                navigator.clipboard?.writeText(generatedKey.apiKey);
                message.success('API Key 已复制');
              }}
            >
              复制
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => editingKey ? Modal.confirm({
              title: '重置密钥？', content: '保存后原密钥失效，调用方需要更新 X-API-Key。',
              okText: '重置', cancelText: '取消', onOk: handleRegenerate,
            }) : handleRegenerate()}>
              重置密钥
            </Button>
          </div>
        </Form.Item>

        <Form.Item
          label="订阅授权（只允许访问已授权的 API）"
          className="mb-2.5"
        >
          <SubscriptionTreeTransfer
            subscriptions={subscriptions}
            models={models}
            versions={versions}
            flags={flags}
            targetKeys={boundSubscriptionIds}
            onChange={setBoundSubscriptionIds}
            height={270}
          />
        </Form.Item>

        <Form.Item name="description" label="备注说明" className="mb-0">
          <Input.TextArea rows={2} placeholder="记录授权负责人、使用环境或安全审计备注" />
        </Form.Item>
      </Form>
    </Modal>
  );
};
