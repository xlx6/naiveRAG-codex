# 1.Chat Model

## 基础调用

```python
import os
from openai import OpenAI

client = OpenAI(
    # 若没有配置环境变量，请用百炼API Key将下行替换为：api_key="sk-xxx"
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/api/v2/apps/protocols/compatible-mode/v1",
)

response = client.responses.create(
    model="qwen3.5-plus",
    input="你能做些什么？"
)

# 获取模型回复
print(response.output_text)
```

## 流式输出

```python
import os
from openai import OpenAI

client = OpenAI(
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/api/v2/apps/protocols/compatible-mode/v1",
)

stream = client.responses.create(
    model="qwen3.5-plus",
    input="请简单介绍一下人工智能。",
    stream=True
)

print("开始接收流式输出:")
for event in stream:
    if event.type == 'response.output_text.delta':
        print(event.delta, end='', flush=True)
    elif event.type == 'response.completed':
        print("\n流式输出完成")
        print(f"总Token数: {event.response.usage.total_tokens}")
```

## 多轮对话

```python
import os
from openai import OpenAI

client = OpenAI(
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/api/v2/apps/protocols/compatible-mode/v1",
)

# 第一轮对话
response1 = client.responses.create(
    model="qwen3.5-plus",
    input="我的名字是张三，请记住。"
)
print(f"第一轮回复: {response1.output_text}")

# 第二轮对话 - 使用 previous_response_id 关联上下文，响应id有效期为7天
response2 = client.responses.create(
    model="qwen3.5-plus",
    input="你还记得我的名字吗？",
    previous_response_id=response1.id
)
print(f"第二轮回复: {response2.output_text}")
```

# 2.Embedding Model

```python
import os
from openai import OpenAI

input_text = "衣服的质量杠杠的"

client = OpenAI(
    api_key=os.getenv("DASHSCOPE_API_KEY"),  
    base_url="https://dashscope.aliyuncs.com/compatible-mode/v1"
)

completion = client.embeddings.create(
    model="text-embedding-v4",
    input=input_text
)

print(completion.model_dump_json())
```

## 模型选择

选择合适的模型取决于您的输入数据类型和应用场景。

- **处理纯文本或代码**：推荐使用 `text-embedding-v4`。它是当前性能最强的模型，支持任务指令（instruct）、稀疏向量等高级功能，能覆盖绝大多数文本处理场景。
- **处理多模态内容**：
  - **融合多模态向量：**若要将单模态或混合模态输入表征为融合向量，适用于跨模态检索、图搜等场景，可使用 `qwen2.5-vl-embedding` 或 `qwen3-vl-embedding`。例如，输入一张衬衫图片并附加文本“找相似风格但更显年轻的款式”，模型能将图像和文本指令融合成一个向量进行理解。
  - **独立向量：**若要为每个输入（如图片和其对应的文字标题）生成独立的向量，可选择 `tongyi-embedding-vision-plus` 、 `tongyi-embedding-vision-flash`或通用多模态模型`multimodal-embedding-v1`为每个输入部分（图片、文字）生成一个独立的向量。
- **处理大规模数据**：若您需要处理大规模、非实时的文本数据，建议使用 `text-embedding-v4` 并结合 [OpenAI兼容-Batch调用](https://help.aliyun.com/zh/model-studio/batch-interfaces-compatible-with-openai/)，以显著降低成本。

下表包含所有可用向量化模型的详细规格。

### **文本向量**

北京

| **模型名称**      | **向量维度**                                        | **批次大小** | **单批次最大处理Token数（**[注](https://help.aliyun.com/zh/model-studio/billing-for-model-studio#f300d75bd5rb2)**）** | **单价（每千输入Token）**                                    | **免费额度**[（注）](https://help.aliyun.com/zh/model-studio/new-free-quota#591f3dfedfyzj) | **支持语种**                                                 |
| ----------------- | --------------------------------------------------- | ------------ | ------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------ |
| text-embedding-v4 | 2,048、1,536、1,024（默认）、768、512、256、128、64 | 10           | 8,192                                                        | 0.0005元[Batch接口调用](https://help.aliyun.com/zh/model-studio/batch-interfaces-compatible-with-openai/)：0.00025元 | 100万Token有效期：百炼开通后90天内                           | 中文、英语、西班牙语、法语、葡萄牙语、印尼语、日语、韩语、德语、俄罗斯语等100+主流语种 |

**说明**

批次大小指单次API调用中能处理的文本数量上限。例如，text-embedding-v4的批次大小为10，意味着一次请求最多可传入10个文本进行向量化，且每个文本不得超过 8192 个Token。这个限制适用于：

- 字符串数组输入：数组最多包含10个元素。
- 文件输入：文本文件最多包含10行文本。

## 核心功能

### 切换向量维度

- **通用场景（推荐）**：1024 维度是性能与成本的最佳平衡点，适用于绝大多数语义检索任务。
- **追求精度**：对于高精度要求领域，可选择 1536 或 2048 维度。这会带来一定的精度提升，但存储和计算开销会显著增加。
- **资源受限**：在对成本极其敏感的场景下，可选择 768 及以下维度。这能显著降低资源消耗，但会损失部分语义信息。

```python
import os
from openai import OpenAI

client = OpenAI(
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
)

resp = client.embeddings.create(
    model="text-embedding-v4",
    input=["喜欢，以后还来这里买"],
    # 将向量维度设置为 256
    dimensions=256
)
print(f"向量维度: {len(resp.data[0].embedding)}")
```

### 区分查询与文档文本 (text_type)

> 该参数目前仅支持通过DashScope SDK及API启用。

为了在搜索类任务中取得最佳效果，应根据任务目标对不同的内容进行有针对性的向量化处理，以充分发挥各自的作用。`text_type` 参数正是为此设计：

- `**text_type: 'query'**`：用于用户输入的**查询文本**。模型将生成一个类似“标题”的向量，更具方向性，专为“提问”和“查找”进行优化。
- `**text_type: 'document'**` (默认值)：用于存入底库的**文档文本**。模型将生成一个类似“正文”的向量，包含更全面的信息，专为“被匹配”进行优化。

当使用短文本去匹配长文本时，应区分 `query` 和 `document`。而在聚类、分类等所有文本处于相同角色的任务中，则无需设置此参数。

### 使用任务指令提升效果 (instruct)

> 该参数目前仅支持通过DashScope SDK及API启用。

通过提供明确的英文任务指令（instruct），可以引导 `text-embedding-v4` 模型针对特定检索场景优化向量质量，有效提升精度。使用此功能时，必须将 `text_type` 参数设置为 `query`。

 

```python
# 场景：为搜索引擎构建文档向量时，可以添加指令以优化用于检索的向量质量。
resp = dashscope.TextEmbedding.call(
    model="text-embedding-v4",
    input="机器学习的相关论文",
    text_type="query",
    instruct="Given a research paper query, retrieve relevant research paper"
)
```

## 应用示例

> 以下为功能演示代码。在生产环境中，请预先计算向量并持久化存储在向量数据库中，检索时仅需计算查询向量。

### 语义搜索

通过计算查询与文档之间的向量相似度，实现精准的语义匹配。

 

```python
import dashscope
import numpy as np
from dashscope import TextEmbedding

def cosine_similarity(a, b):
    """计算余弦相似度"""
    return np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b))

def semantic_search(query, documents, top_k=5):
    """语义搜索"""
    # 生成查询向量
    query_resp = TextEmbedding.call(
        model="text-embedding-v4",
        input=query,
        dimension=1024
    )
    query_embedding = query_resp.output['embeddings'][0]['embedding']

    # 生成文档向量
    doc_resp = TextEmbedding.call(
        model="text-embedding-v4",
        input=documents,
        dimension=1024
    )

    # 计算相似度
    similarities = []
    for i, doc_emb in enumerate(doc_resp.output['embeddings']):
        similarity = cosine_similarity(query_embedding, doc_emb['embedding'])
        similarities.append((i, similarity))

    # 排序并返回top_k结果
    similarities.sort(key=lambda x: x[1], reverse=True)
    return [(documents[i], sim) for i, sim in similarities[:top_k]]

# 使用示例
documents = [
    "人工智能是计算机科学的一个分支",
    "机器学习是实现人工智能的重要方法",
    "深度学习是机器学习的一个子领域"
]
query = "什么是AI？"
results = semantic_search(query, documents, top_k=2)
for doc, sim in results:
    print(f"相似度: {sim:.3f}, 文档: {doc}")
    
```

