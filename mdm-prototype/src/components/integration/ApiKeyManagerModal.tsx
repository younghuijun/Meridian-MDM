import React, { useEffect, useState } from 'react';
import { Button, Form, Input, InputNumber, Modal, Select, Space, Switch, Tag, message } from 'antd';
import { CopyOutlined, KeyOutlined, ReloadOutlined } from '@ant-design/icons';
import type { SubscriptionApiKey, SubscriptionView } from '../../types';
import {
  generateRandomApiKey,
  normalizeSubscription,
  SUBSCRIPTION_FORMAT_META,
  SUBSCRIPTION_OBJECT_META,
} from '../../utils/subscriptionEngine';

interface ApiKeyManagerModalProps {
  open: boolean;
  editingKey: SubscriptionApiKey | null;
  subscriptions: SubscriptionView[];
  onClose: () => void;
  onSave: (record: SubscriptionApiKey) => void;
}

export const ApiKeyManagerModal: React.FC<ApiKeyManagerModalProps> = ({
  open,
  editingKey,
  subscriptions,
  onClose,
  onSave,
}) => {
  const [form] = Form.useForm();
  const [generatedKey, setGeneratedKey] = useState<{ apiKey: string; keyPrefix: string }>({
    apiKey: '',
    keyPrefix: '',
  });

  useEffect(() => {
    if (!open) return;
    if (editingKey) {
      setGeneratedKey({ apiKey: editingKey.apiKey, keyPrefix: editingKey.keyPrefix });
      form.setFieldsValue({
        name: editingKey.name,
        consumerSystem: editingKey.consumerSystem || '',
        boundSubscriptionIds: editingKey.boundSubscriptionIds,
        rateLimitQps: editingKey.rateLimitQps || 200,
        enabled: editingKey.status === 'Active',
        description: editingKey.description || '',
      });
    } else {
      const fresh = generateRandomApiKey();
      setGeneratedKey(fresh);
      form.setFieldsValue({
        name: '',
        consumerSystem: '',
        boundSubscriptionIds: [],
        rateLimitQps: 200,
        enabled: true,
        description: '',
      });
    }
  }, [open, editingKey, form]);

  const handleRegenerate = () => {
    const fresh = generateRandomApiKey();
    setGeneratedKey(fresh);
    message.info('已重新生成新的 API Key 密钥，保存后生效');
  };

  const handleOk = async () => {
    const vals = await form.validateFields();
    const next: SubscriptionApiKey = {
      id: editingKey ? editingKey.id : `ak-${Date.now()}`,
      name: vals.name.trim(),
      consumerSystem: (vals.consumerSystem || '').trim(),
      apiKey: generatedKey.apiKey,
      keyPrefix: generatedKey.keyPrefix,
      boundSubscriptionIds: vals.boundSubscriptionIds || [],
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
      width={620}
      destroyOnClose
      title={
        <Space size={6}>
          <KeyOutlined className="text-blue-600" />
          <span>{editingKey ? `编辑 API Key 与订阅绑定：${editingKey.name}` : '创建 API Key 访问凭证'}</span>
        </Space>
      }
      okText={editingKey ? '保存授权配置' : '创建凭证'}
    >
      <Form form={form} layout="vertical" size="small">
        <div className="grid grid-cols-12 gap-3">
          <Form.Item
            name="name"
            label="凭证 / 客户端名称"
            rules={[{ required: true, message: '请输入凭证名称' }]}
            className="col-span-7 mb-2.5"
          >
            <Input placeholder="如 CRM 客户中台生产凭证" />
          </Form.Item>
          <Form.Item name="consumerSystem" label="消费方系统标识" className="col-span-5 mb-2.5">
            <Input placeholder="如 Salesforce / SAP / BI" />
          </Form.Item>
        </div>

        <Form.Item label="API Key 密钥（请求头 X-API-Key）" className="mb-2.5">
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
            <Button icon={<ReloadOutlined />} onClick={handleRegenerate}>
              重置密钥
            </Button>
          </div>
        </Form.Item>

        <Form.Item
          name="boundSubscriptionIds"
          label="绑定授权可访问的数据订阅服务（仅绑定的订阅允许通过此 API Key 拉取数据）"
          className="mb-2.5"
        >
          <Select
            mode="multiple"
            allowClear
            placeholder="选择要授权给该 API Key 的数据订阅服务"
            optionFilterProp="label"
            options={subscriptions.map((raw) => {
              const s = normalizeSubscription(raw);
              const objLabel = SUBSCRIPTION_OBJECT_META[s.objectType].label;
              const fmtLabel = SUBSCRIPTION_FORMAT_META[s.format].cnName;
              return {
                label: `${s.name} (${s.viewCode}) [${s.modelKey} · ${objLabel}/${fmtLabel}]`,
                value: s.id,
              };
            })}
          />
        </Form.Item>

        <div className="grid grid-cols-12 gap-3">
          <Form.Item name="rateLimitQps" label="限流配额 (QPS)" className="col-span-5 mb-2.5">
            <InputNumber min={10} max={5000} step={50} className="w-full" addonAfter="req/s" />
          </Form.Item>
          <Form.Item
            name="enabled"
            label="凭证状态"
            valuePropName="checked"
            className="col-span-7 mb-2.5"
          >
            <Switch checkedChildren="启用" unCheckedChildren="禁用" />
          </Form.Item>
        </div>

        <Form.Item name="description" label="备注说明" className="mb-0">
          <Input.TextArea rows={2} placeholder="记录授权负责人、使用环境或安全审计备注" />
        </Form.Item>
      </Form>
    </Modal>
  );
};
