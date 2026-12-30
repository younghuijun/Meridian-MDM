import React, { useEffect, useState } from 'react';
import {
  Alert,
  Form,
  Input,
  InputNumber,
  Modal,
  Typography,
} from 'antd';
import type {
  MdmVersion,
  ModelMeta,
  SubscriptionApiKey,
  SubscriptionView,
} from '../../types';
import { SubscriptionTreeTransfer } from './SubscriptionTreeTransfer';

const { Text } = Typography;

interface ApiKeyManagerModalProps {
  open: boolean;
  editingKey: SubscriptionApiKey | null;
  subscriptions: SubscriptionView[];
  models: Record<string, ModelMeta>;
  versions: MdmVersion[];
  onClose: () => void;
  onSave: (
    payload: {
      consumerName: string;
      consumerSystem?: string;
      boundSubscriptionIds: string[];
      rateLimitQps: number;
      description?: string;
    },
    editingId?: string
  ) => Promise<void>;
}

export const ApiKeyManagerModal: React.FC<ApiKeyManagerModalProps> = ({
  open,
  editingKey,
  subscriptions,
  models,
  versions,
  onClose,
  onSave,
}) => {
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingKey) {
      form.setFieldsValue({
        consumerName: editingKey.consumerName,
        consumerSystem: editingKey.consumerSystem || '',
        boundSubscriptionIds: editingKey.boundSubscriptionIds || [],
        rateLimitQps: editingKey.rateLimitQps ?? 200,
        description: editingKey.description || '',
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        boundSubscriptionIds: [],
        rateLimitQps: 200,
      });
    }
  }, [open, editingKey, form]);

  const handleOk = async () => {
    const vals = await form.validateFields();
    setSubmitting(true);
    try {
      await onSave(
        {
          consumerName: vals.consumerName.trim(),
          consumerSystem: vals.consumerSystem?.trim() || '',
          boundSubscriptionIds: vals.boundSubscriptionIds || [],
          rateLimitQps: Number(vals.rateLimitQps || 200),
          description: vals.description?.trim() || '',
        },
        editingKey?.id
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={editingKey ? `编辑 API Key 授权 · ${editingKey.consumerName}` : '创建 API Key 访问凭证'}
      width={860}
      okText={editingKey ? '保存授权' : '生成并授权'}
      confirmLoading={submitting}
      onCancel={onClose}
      onOk={handleOk}
      destroyOnClose
    >
      <Alert
        type="info"
        showIcon
        className="mb-4"
        message="API Key 仅在创建或重置时展示一次完整明文，服务端仅持久化不可逆 SHA-256 哈希与前缀。"
      />
      <Form form={form} layout="vertical">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Form.Item
            name="consumerName"
            label="应用 / 凭证名称"
            rules={[{ required: true, message: '请输入应用名称' }]}
          >
            <Input placeholder="例如：SAP ERP 集成应用" />
          </Form.Item>
          <Form.Item name="consumerSystem" label="所属下游系统">
            <Input placeholder="如：SAP S/4HANA / BI 数仓" />
          </Form.Item>
          <Form.Item name="rateLimitQps" label="限流配额 (QPS)">
            <InputNumber min={10} max={5000} className="w-full" />
          </Form.Item>
        </div>

        <Form.Item
          name="boundSubscriptionIds"
          label="绑定授权可访问的数据订阅服务（按 模型 / 版本 / 数据对象 树形授权）"
        >
          <SubscriptionTreeTransfer
            subscriptions={subscriptions}
            models={models}
            versions={versions}
          />
        </Form.Item>

        <Form.Item name="description" label="用途说明">
          <Input.TextArea rows={2} placeholder="说明该凭证的业务调用场景、负责人或有效期" />
        </Form.Item>
        <Text type="secondary" className="text-xs">
          提示：下游系统调用 Open API 时请在 HTTP Header 中携带 X-API-Key: &lt;plainKey&gt;，每次调用均实时记入审计日志。
        </Text>
      </Form>
    </Modal>
  );
};
