import React, { useEffect, useState } from 'react';
import {
  Alert,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import type { MqBrokerType, MqConnector } from '../../types';

const { Text } = Typography;

interface MqConnectorModalProps {
  open: boolean;
  editingConnector: MqConnector | null;
  onClose: () => void;
  onSave: (payload: Partial<MqConnector>, editingId?: string) => Promise<void>;
}

const BROKER_META: Record<
  MqBrokerType,
  { label: string; color: string; placeholder: string; nsLabel: string; nsPlaceholder: string; supported: boolean }
> = {
  KAFKA: {
    label: 'Apache Kafka',
    color: 'blue',
    placeholder: 'kafka-01.internal:9092,kafka-02.internal:9092',
    nsLabel: 'Client ID / 集群标识',
    nsPlaceholder: 'mdm-producer-prod',
    supported: true,
  },
  RABBITMQ: {
    label: 'RabbitMQ (AMQP)',
    color: 'orange',
    placeholder: 'amqp://rabbitmq.internal:5672',
    nsLabel: 'Virtual Host (vhost)',
    nsPlaceholder: '/mdm',
    supported: false,
  },
  ROCKETMQ: {
    label: 'Apache RocketMQ',
    color: 'purple',
    placeholder: 'rocketmq-namesrv.internal:9876',
    nsLabel: 'Namespace / Group',
    nsPlaceholder: 'MDM_PRODUCER_GROUP',
    supported: false,
  },
};

export const MqConnectorModal: React.FC<MqConnectorModalProps> = ({
  open,
  editingConnector,
  onClose,
  onSave,
}) => {
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const brokerType: MqBrokerType = Form.useWatch('brokerType', form) || 'KAFKA';
  const authType: string = Form.useWatch('authType', form) || 'SASL_PLAIN';
  const meta = BROKER_META[brokerType] || BROKER_META.KAFKA;

  useEffect(() => {
    if (!open) return;
    if (editingConnector) {
      form.setFieldsValue({
        name: editingConnector.name,
        brokerType: editingConnector.brokerType,
        endpoints: editingConnector.endpoints,
        vhostOrNamespace: editingConnector.vhostOrNamespace,
        authType: editingConnector.authType,
        username: editingConnector.username,
        secret: '',
        description: editingConnector.description,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        brokerType: 'KAFKA',
        authType: 'SASL_PLAIN',
      });
    }
  }, [open, editingConnector, form]);

  const handleOk = async () => {
    const vals = await form.validateFields();
    setSubmitting(true);
    try {
      await onSave(
        {
          name: vals.name.trim(),
          brokerType: vals.brokerType,
          endpoints: vals.endpoints.trim(),
          vhostOrNamespace: vals.vhostOrNamespace?.trim() || undefined,
          authType: vals.authType,
          username: vals.authType === 'NONE' ? undefined : vals.username?.trim(),
          secret: vals.authType === 'NONE' ? undefined : vals.secret?.trim() || undefined,
          description: vals.description?.trim() || '',
        },
        editingConnector?.id
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={editingConnector ? `编辑 MQ 连接器 · ${editingConnector.name}` : '新建 MQ 连接器'}
      width={620}
      okText={editingConnector ? '保存修改' : '创建连接器'}
      confirmLoading={submitting}
      onCancel={onClose}
      onOk={handleOk}
      destroyOnClose
    >
      <Alert
        type="info"
        showIcon
        className="mb-4"
        message="集中托管 Kafka 连接凭证与集群地址，订阅服务仅需引用连接器并指定 Topic，避免密钥散落。"
      />
      <Form form={form} layout="vertical">
        <Form.Item
          name="name"
          label="连接器名称"
          rules={[{ required: true, message: '请输入连接器名称' }]}
        >
          <Input placeholder="例如：集团 Kafka 主数据总线" />
        </Form.Item>

        <Form.Item name="brokerType" label="消息中间件类型" rules={[{ required: true }]}>
          <Radio.Group className="w-full">
            <Space wrap>
              {(['KAFKA', 'RABBITMQ', 'ROCKETMQ'] as MqBrokerType[]).map((bt) => (
                <Radio.Button key={bt} value={bt} disabled={!BROKER_META[bt].supported}>
                  <Space size={4}>
                    <Tag
                      color={BROKER_META[bt].supported ? BROKER_META[bt].color : 'default'}
                      className="!m-0"
                    >
                      {bt}
                    </Tag>
                    <span className={BROKER_META[bt].supported ? '' : 'text-slate-400'}>
                      {BROKER_META[bt].label}
                    </span>
                    {!BROKER_META[bt].supported && (
                      <Tag className="!m-0 !text-[10px]">后续支持</Tag>
                    )}
                  </Space>
                </Radio.Button>
              ))}
            </Space>
          </Radio.Group>
        </Form.Item>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Form.Item
            name="endpoints"
            label="Broker 连接地址 (Endpoints)"
            rules={[{ required: true, message: '请输入 Broker 地址' }]}
          >
            <Input placeholder={meta.placeholder} />
          </Form.Item>
          <Form.Item name="vhostOrNamespace" label={meta.nsLabel}>
            <Input placeholder={meta.nsPlaceholder} />
          </Form.Item>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Form.Item name="authType" label="认证方式">
            <Select
              options={[
                { label: '无认证 (NONE)', value: 'NONE' },
                { label: 'SASL_PLAIN', value: 'SASL_PLAIN' },
                { label: 'SASL_SCRAM', value: 'SASL_SCRAM' },
                { label: 'AccessKey / Secret', value: 'ACCESS_KEY' },
              ]}
            />
          </Form.Item>
          {authType !== 'NONE' && (
            <>
              <Form.Item name="username" label="账号 / AccessKey">
                <Input placeholder="mdm_producer" />
              </Form.Item>
              <Form.Item
                name="secret"
                label={editingConnector ? '密钥（留空不修改）' : '密码 / Secret'}
              >
                <Input.Password placeholder="AES-256-GCM 密文落库" />
              </Form.Item>
            </>
          )}
        </div>

        <Form.Item name="description" label="用途说明">
          <Input.TextArea rows={2} placeholder="说明该连接器面向哪些下游业务系统或数据湖" />
        </Form.Item>
        <Text type="secondary" className="text-xs">
          提示：密钥落库前将通过服务端 AES-256-GCM 加密，页面仅回显掩码；保存后可在列表中点击「测试连接」验证 Broker 可达性。
        </Text>
      </Form>
    </Modal>
  );
};
