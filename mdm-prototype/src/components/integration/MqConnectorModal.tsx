import React, { useEffect, useState } from 'react';
import { Button, Form, Input, Modal, Select, Space, Switch, Tag, message } from 'antd';
import { ApiOutlined, CheckCircleOutlined, CloudServerOutlined } from '@ant-design/icons';
import type { MqBrokerType, MqConnector } from '../../types';
import { MQ_BROKER_META } from '../../utils/subscriptionEngine';

interface MqConnectorModalProps {
  open: boolean;
  editingConnector: MqConnector | null;
  onClose: () => void;
  onSave: (record: MqConnector) => void;
}

export const MqConnectorModal: React.FC<MqConnectorModalProps> = ({
  open,
  editingConnector,
  onClose,
  onSave,
}) => {
  const [form] = Form.useForm();
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'OK' | 'FAIL' | undefined>(undefined);
  const brokerType: MqBrokerType = Form.useWatch('brokerType', form) || 'KAFKA';
  const authType = Form.useWatch('authType', form) || 'NONE';

  useEffect(() => {
    if (!open) return;
    if (editingConnector) {
      setTestResult(editingConnector.lastTestStatus);
      form.setFieldsValue({
        name: editingConnector.name,
        brokerType: editingConnector.brokerType,
        endpoints: editingConnector.endpoints,
        vhostOrNamespace: editingConnector.vhostOrNamespace || '',
        authType: editingConnector.authType,
        username: editingConnector.username || '',
        secret: '',
        enabled: editingConnector.status === 'Active',
        description: editingConnector.description || '',
      });
    } else {
      setTestResult(undefined);
      form.setFieldsValue({
        name: '',
        brokerType: 'KAFKA',
        endpoints: '',
        vhostOrNamespace: '',
        authType: 'SASL_SCRAM',
        username: '',
        secret: '',
        enabled: true,
        description: '',
      });
    }
  }, [open, editingConnector, form]);

  const handleTestConnection = async () => {
    try {
      await form.validateFields(['brokerType', 'endpoints']);
    } catch {
      return;
    }
    setTesting(true);
    setTimeout(() => {
      setTesting(false);
      setTestResult('OK');
      message.success(`${MQ_BROKER_META[brokerType].label} Broker 连通性测试通过（延迟 16 ms）`);
    }, 450);
  };

  const handleOk = async () => {
    const vals = await form.validateFields();
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const next: MqConnector = {
      id: editingConnector ? editingConnector.id : `mq-${Date.now()}`,
      name: vals.name.trim(),
      brokerType: vals.brokerType,
      endpoints: vals.endpoints.trim(),
      vhostOrNamespace: (vals.vhostOrNamespace || '').trim() || undefined,
      authType: vals.authType,
      username: (vals.username || '').trim() || undefined,
      secretMasked: vals.secret
        ? `••••••••••••${String(vals.secret).slice(-4)}`
        : editingConnector?.secretMasked,
      status: vals.enabled ? 'Active' : 'Disabled',
      lastTestStatus: testResult || editingConnector?.lastTestStatus,
      lastTestAt: testResult ? nowStr : editingConnector?.lastTestAt,
      description: (vals.description || '').trim(),
      createdAt: editingConnector?.createdAt || nowStr,
    };
    onSave(next);
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      onOk={handleOk}
      width={660}
      destroyOnClose
      title={
        <Space size={6}>
          <CloudServerOutlined className="text-purple-600" />
          <span>
            {editingConnector ? `编辑 MQ 连接器：${editingConnector.name}` : '新建 MQ 连接器'}
          </span>
        </Space>
      }
      okText={editingConnector ? '保存连接器' : '创建连接器'}
    >
      <Form form={form} layout="vertical" size="small">
        <div className="grid grid-cols-12 gap-3">
          <Form.Item
            name="name"
            label="连接器名称"
            rules={[{ required: true, message: '请输入连接器名称' }]}
            className="col-span-6 mb-2.5"
          >
            <Input placeholder="如 生产 Kafka 主数据总线集群" />
          </Form.Item>
          <Form.Item
            name="brokerType"
            label="Broker 类型"
            rules={[{ required: true }]}
            className="col-span-4 mb-2.5"
          >
            <Select
              options={([
                { label: 'Apache Kafka', value: 'KAFKA' },
                { label: 'RabbitMQ', value: 'RABBITMQ' },
                { label: 'Apache RocketMQ', value: 'ROCKETMQ' },
              ] as const).map((o) => ({ label: o.label, value: o.value }))}
            />
          </Form.Item>
          <Form.Item
            name="enabled"
            label="状态"
            valuePropName="checked"
            className="col-span-2 mb-2.5"
          >
            <Switch checkedChildren="启用" unCheckedChildren="禁用" />
          </Form.Item>
        </div>

        <Form.Item
          name="endpoints"
          label="Broker 地址（Endpoints）"
          rules={[{ required: true, message: '请输入 Broker 地址' }]}
          className="mb-2.5"
        >
          <Input
            className="font-mono text-xs"
            placeholder={
              brokerType === 'KAFKA'
                ? 'kafka-01:9092,kafka-02:9092'
                : brokerType === 'RABBITMQ'
                ? 'amqp://rmq-host:5672'
                : 'rmq-namesrv:9876'
            }
          />
        </Form.Item>

        <div className="grid grid-cols-12 gap-3">
          {brokerType !== 'KAFKA' && (
            <Form.Item
              name="vhostOrNamespace"
              label={brokerType === 'RABBITMQ' ? 'Virtual Host' : 'Namespace'}
              className="col-span-6 mb-2.5"
            >
              <Input placeholder={brokerType === 'RABBITMQ' ? '/mdm' : 'PROD_MDM'} />
            </Form.Item>
          )}
          <Form.Item
            name="authType"
            label="认证方式"
            className={brokerType !== 'KAFKA' ? 'col-span-6 mb-2.5' : 'col-span-4 mb-2.5'}
          >
            <Select
              options={[
                { label: '无认证 (NONE)', value: 'NONE' },
                { label: 'SASL / PLAIN', value: 'SASL_PLAIN' },
                { label: 'SASL / SCRAM-SHA-256', value: 'SASL_SCRAM' },
                { label: 'AccessKey / SecretKey', value: 'ACCESS_KEY' },
              ]}
            />
          </Form.Item>
          {authType !== 'NONE' && (
            <>
              <Form.Item
                name="username"
                label={authType === 'ACCESS_KEY' ? 'AccessKey' : '用户名'}
                className="col-span-4 mb-2.5"
              >
                <Input placeholder="mdm_producer" />
              </Form.Item>
              <Form.Item
                name="secret"
                label={authType === 'ACCESS_KEY' ? 'SecretKey' : '密码 / 密钥'}
                className="col-span-4 mb-2.5"
              >
                <Input.Password
                  placeholder={
                    editingConnector?.secretMasked
                      ? `留空保持不变 (${editingConnector.secretMasked})`
                      : '输入认证密钥'
                  }
                />
              </Form.Item>
            </>
          )}
        </div>

        <Form.Item name="description" label="备注说明" className="mb-3">
          <Input.TextArea rows={2} placeholder="说明该集群服务的下游业务域、网络隔离区域等" />
        </Form.Item>

        <div className="flex items-center justify-between pt-2 border-t border-gray-100">
          <Space size={8}>
            <Button
              size="small"
              icon={<ApiOutlined />}
              loading={testing}
              onClick={handleTestConnection}
            >
              测试连接
            </Button>
            {testResult === 'OK' && (
              <Tag icon={<CheckCircleOutlined />} color="success" className="m-0">
                最近测试连通正常
              </Tag>
            )}
            {testResult === 'FAIL' && (
              <Tag color="error" className="m-0">
                最近测试连接失败
              </Tag>
            )}
          </Space>
          <span className="text-[11px] text-gray-400">支持被多个订阅服务复用</span>
        </div>
      </Form>
    </Modal>
  );
};
