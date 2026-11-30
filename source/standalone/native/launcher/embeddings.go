package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type vectors struct {
	Topics    []string `json:"topics"`
	Dimension int      `json:"dimension"`
	Pooling   string   `json:"pooling"`
	SHA       string   `json:"sha256"`
	Center    []byte   `json:"center"`
	Centers   []byte   `json:"centers"`
}

func loadVectors(webroot, filename, sha string) (*vectors, error) {
	if filename == "" {
		return nil, nil
	}
	if filename != filepath.Base(filename) || !strings.HasSuffix(filename, ".js") {
		return nil, errors.New("잘못된 주제 기준 파일 이름입니다.")
	}
	raw, err := os.ReadFile(filepath.Join(webroot, "llm", filename))
	if err != nil {
		return nil, err
	}
	const prefix = "globalThis.CompostTopicVectors="
	text := strings.TrimSpace(string(raw))
	if len(raw) > 2<<20 || !strings.HasPrefix(text, prefix) || !strings.HasSuffix(text, ";") {
		return nil, errors.New("주제 기준 파일이 손상되었습니다.")
	}
	var v vectors
	if json.Unmarshal([]byte(text[len(prefix):len(text)-1]), &v) != nil || len(v.Topics) != len(topics) || v.Dimension <= 0 || v.Dimension > 4096 || len(v.Center) != 4*v.Dimension || len(v.Centers) != 4*v.Dimension*len(topics) || v.Pooling != "mean" || v.SHA != sha {
		return nil, errors.New("주제 기준과 모델 구성이 일치하지 않습니다.")
	}
	for i, topic := range topics {
		if v.Topics[i] != topic {
			return nil, errors.New("주제 목록이 일치하지 않습니다.")
		}
	}
	return &v, nil
}
func scalar(raw []byte, i int) float64 {
	return float64(math.Float32frombits(binary.LittleEndian.Uint32(raw[i*4:])))
}
func (v *vectors) rank(q []float64) (answer, error) {
	if len(q) != v.Dimension {
		return answer{}, errors.New("문장 분석 결과의 차원이 다릅니다.")
	}
	norm := 0.0
	for _, v := range q {
		norm += v * v
	}
	if norm == 0 || math.IsNaN(norm) || math.IsInf(norm, 0) {
		return answer{}, errors.New("문장 분석 결과를 확인할 수 없습니다.")
	}
	norm = math.Sqrt(norm)
	centered := 0.0
	for i := range q {
		q[i] = q[i]/norm - scalar(v.Center, i)
		centered += q[i] * q[i]
	}
	if centered == 0 || math.IsNaN(centered) || math.IsInf(centered, 0) {
		return answer{}, errors.New("질문의 주제를 구별할 수 없습니다.")
	}
	centered = math.Sqrt(centered)
	type match struct {
		topic string
		score float64
	}
	scores := make([]match, len(v.Topics))
	for i, topic := range v.Topics {
		dot := 0.0
		for j, value := range q {
			dot += value * scalar(v.Centers, i*v.Dimension+j)
		}
		scores[i] = match{topic: topic, score: dot / centered}
	}
	sort.SliceStable(scores, func(i, j int) bool { return scores[i].score > scores[j].score })
	margin := scores[0].score - scores[1].score
	return answer{Topic: scores[0].topic, Alternatives: []string{scores[0].topic, scores[1].topic}, Margin: &margin, Method: "model"}, nil
}
func (e *engine) embed(ctx context.Context, q string) (answer, error) {
	payload, _ := json.Marshal(map[string]string{"input": q, "model": "compost-local"})
	response, err := e.call(ctx, http.MethodPost, "/v1/embeddings", payload)
	if err != nil {
		return answer{}, errors.New("내장 모델이 질문을 읽지 못했습니다.")
	}
	defer response.Body.Close()
	var arr struct {
		Data []struct {
			Embedding []float64 `json:"embedding"`
		}
	}
	if response.StatusCode != 200 || json.NewDecoder(io.LimitReader(response.Body, 128<<10)).Decode(&arr) != nil || len(arr.Data) != 1 {
		return answer{}, errors.New("내장 모델의 문장 분석 결과를 읽지 못했습니다.")
	}
	result, err := e.vectors.rank(arr.Data[0].Embedding)
	result.Model = e.tag
	return result, err
}
